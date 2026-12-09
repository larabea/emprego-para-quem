"""Coleta dos microdados do Novo Caged (PDET/MTE) e recorte do Piauí.

Fluxo por arquivo (.7z ou .txt):
  1. lista as pastas de declaração <ano>/<AAAAMM> no FTP oficial (ou numa
     pasta local com a mesma estrutura, usada em testes);
  2. baixa o arquivo se ele não estiver no cache com o mesmo tamanho;
  3. extrai o .txt, lê com DuckDB (separador ';', UTF-8), filtra UF = 22 e
     grava um Parquet só com as colunas usadas. O .txt nacional é apagado.
"""
from __future__ import annotations

import hashlib
import logging
import re
import shutil
import subprocess
import unicodedata
from dataclasses import dataclass
from pathlib import Path

import duckdb

from .config import CACHE, fontes
from .rede import FTPCaged

log = logging.getLogger("caged")

COLUNAS_OBRIGATORIAS = [
    "competenciamov", "uf", "municipio", "secao", "saldomovimentacao",
    "cbo2002ocupacao", "graudeinstrucao", "idade", "horascontratuais",
    "racacor", "sexo", "salario", "indtrabintermitente", "indtrabparcial",
]
COLUNAS_OPCIONAIS = ["subclasse", "tipomovimentacao", "competenciadec", "indicadordeforadoprazo"]
RE_ARQ = re.compile(r"^(CAGEDMOV|CAGEDFOR|CAGEDEXC)(\d{6})\.(7z|txt)$", re.I)


def normalizar_nome(nome: str) -> str:
    s = unicodedata.normalize("NFKD", nome).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", s.lower())


@dataclass
class ArquivoCaged:
    tipo: str          # MOV | FOR | EXC
    pasta: int         # AAAAMM da pasta de declaração
    nome: str          # nome do arquivo no servidor
    caminho_rel: str   # relativo à raiz da fonte


class OrigemCaged:
    """Abstrai FTP oficial ou diretório local com a mesma estrutura."""

    def __init__(self, local: Path | None = None):
        cfg = fontes()["caged"]
        self.local = local
        self.cfg = cfg
        self.ftp = None if local else FTPCaged(cfg["ftp_host"], cfg["ftp_dir"])

    def descricao(self) -> str:
        if self.local:
            return f"diretório local {self.local} (teste)"
        return f"ftp://{self.cfg['ftp_host']}{self.cfg['ftp_dir']}"

    def listar_pastas(self) -> list[int]:
        if self.local:
            pastas = [p.name for p in self.local.glob("*/*") if p.is_dir()]
        else:
            pastas = []
            for ano in self.ftp.listar():
                if re.fullmatch(r"\d{4}", ano):
                    pastas += [m for m in self.ftp.listar(ano) if re.fullmatch(r"\d{6}", m)]
        return sorted(int(p) for p in pastas if re.fullmatch(r"\d{6}", p))

    def listar_arquivos(self, pasta: int) -> list[ArquivoCaged]:
        ano = str(pasta)[:4]
        if self.local:
            nomes = [p.name for p in (self.local / ano / str(pasta)).glob("*")]
        else:
            nomes = self.ftp.listar(f"{ano}/{pasta}")
        out = []
        for n in nomes:
            m = RE_ARQ.match(n)
            if m:
                out.append(ArquivoCaged(m.group(1).upper()[5:], pasta, n, f"{ano}/{pasta}/{n}"))
        return out

    def obter(self, arq: ArquivoCaged) -> Path:
        destino = CACHE / "caged" / "bruto" / arq.nome
        if self.local:
            origem = self.local / arq.caminho_rel
            if not destino.exists() or destino.stat().st_size != origem.stat().st_size:
                destino.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(origem, destino)
            return destino
        remoto = self.ftp.tamanho(arq.caminho_rel)
        if destino.exists() and remoto is not None and destino.stat().st_size == remoto:
            log.info("cache: %s", arq.nome)
            return destino
        log.info("baixando %s (%s bytes)", arq.nome, remoto)
        return self.ftp.baixar(arq.caminho_rel, destino)

    def fechar(self):
        if self.ftp:
            self.ftp.fechar()


def _extrair(arquivo: Path, pasta_tmp: Path) -> Path:
    if arquivo.suffix.lower() == ".txt":
        return arquivo
    pasta_tmp.mkdir(parents=True, exist_ok=True)
    try:
        import py7zr
        with py7zr.SevenZipFile(arquivo, "r") as z:
            z.extractall(path=pasta_tmp)
    except Exception as e:  # noqa: BLE001 - fallback para o binário 7z
        log.warning("py7zr falhou (%s); tentando 7z", e)
        if not shutil.which("7z"):
            raise
        subprocess.run(["7z", "x", "-y", f"-o{pasta_tmp}", str(arquivo)], check=True, capture_output=True)
    txts = sorted(pasta_tmp.glob("*.txt"))
    if len(txts) != 1:
        raise RuntimeError(f"{arquivo.name}: esperado 1 .txt, encontrado {len(txts)}")
    return txts[0]


def sha256(caminho: Path) -> str:
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def recortar_uf(arq: ArquivoCaged, bruto: Path, uf: int) -> tuple[Path, int, dict]:
    """Extrai, filtra a UF e grava Parquet. Retorna (parquet, linhas, info)."""
    destino = CACHE / "caged" / "pi" / f"{arq.nome.rsplit('.', 1)[0]}.parquet"
    marca = destino.with_suffix(".sha256")
    digest = sha256(bruto)
    if destino.exists() and marca.exists() and marca.read_text().strip() == digest:
        n = duckdb.connect().execute(f"select count(*) from read_parquet('{destino}')").fetchone()[0]
        return destino, n, {"sha256": digest, "cache": True}
    tmp = CACHE / "caged" / "tmp" / arq.nome
    txt = _extrair(bruto, tmp)
    con = duckdb.connect()
    con.execute(
        f"create view bruto as select * from read_csv('{txt}', delim=';', header=true, "
        f"all_varchar=true, encoding='utf-8', quote='\"', ignore_errors=false)"
    )
    originais = [r[0] for r in con.execute("describe bruto").fetchall()]
    mapa = {normalizar_nome(c): c for c in originais}
    faltando = [c for c in COLUNAS_OBRIGATORIAS if c not in mapa]
    if faltando:
        raise RuntimeError(f"{arq.nome}: colunas obrigatórias ausentes {faltando}; encontradas {originais}")
    sel = [f'trim("{mapa[c]}") as {c}' for c in COLUNAS_OBRIGATORIAS]
    sel += [f'trim("{mapa[c]}") as {c}' if c in mapa else f"null::varchar as {c}" for c in COLUNAS_OPCIONAIS]
    destino.parent.mkdir(parents=True, exist_ok=True)
    con.execute(
        f"copy (select '{arq.tipo}' as tipo_arquivo, {arq.pasta} as pasta_declaracao, {', '.join(sel)} "
        f"from bruto where trim(\"{mapa['uf']}\") = '{uf}') to '{destino}' (format parquet)"
    )
    n = con.execute(f"select count(*) from read_parquet('{destino}')").fetchone()[0]
    con.close()
    marca.write_text(digest)
    if tmp.exists():
        shutil.rmtree(tmp, ignore_errors=True)
    return destino, n, {"sha256": digest, "cache": False}


def coletar(origem: OrigemCaged, competencia_atual: int | None, forcar: bool) -> dict:
    """Retorna dict com novidade, competências, arquivos e parquet gerados."""
    cfg = fontes()["caged"]
    uf = fontes()["uf"]["codigo_ibge"]
    pastas = [p for p in origem.listar_pastas() if p >= cfg["competencia_minima"]]
    pastas_mov = [p for p in pastas if any(a.tipo == "MOV" for a in origem.listar_arquivos(p))]
    if not pastas_mov:
        raise RuntimeError("nenhuma pasta com CAGEDMOV encontrada na fonte")
    ultima = max(pastas_mov)
    if competencia_atual is not None and ultima <= competencia_atual and not forcar:
        return {"novidade": False, "competencia_mais_recente": ultima}
    comps = sorted(pastas_mov)[-int(cfg["meses_processados"]):]
    primeira = comps[0]
    arquivos = []
    for p in pastas:
        if p < primeira:
            continue
        for a in origem.listar_arquivos(p):
            if a.tipo == "MOV" and p not in comps:
                continue
            arquivos.append(a)
    registros, parquets = [], []
    for a in sorted(arquivos, key=lambda x: (x.pasta, x.tipo)):
        bruto = origem.obter(a)
        pq, n, info = recortar_uf(a, bruto, uf)
        parquets.append(pq)
        registros.append({"arquivo": a.nome, "tipo": a.tipo, "pasta": a.pasta,
                          "tamanho_bytes": bruto.stat().st_size, "linhas_uf": n, **info})
    return {"novidade": True, "competencia_mais_recente": ultima, "competencias": comps,
            "arquivos": registros, "parquets": [str(p) for p in parquets], "origem": origem.descricao()}
