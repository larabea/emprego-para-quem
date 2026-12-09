"""Testes do pipeline com dados 100% sintéticos (tests/fixtures/gerar_fixture.py).

Rodar:  python -m pytest -q
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "tests" / "fixtures"))
import gerar_fixture  # noqa: E402


def _hashes(pasta: Path) -> dict[str, str]:
    return {str(p.relative_to(pasta)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(pasta.rglob("*")) if p.is_file() and p.name != "manifest.json"}


def _rodar(tmp: Path, fonte: Path, saida: Path, *extra: str) -> subprocess.CompletedProcess:
    env = {**os.environ, "EPQ_CACHE": str(tmp / "cache"), "EPQ_STAGING": str(tmp / "staging"), "EPQ_REF": str(tmp / "ref")}
    args = [sys.executable, "-m", "pipeline.run", "--saida", str(saida), "--sintetico",
            "--origem-ibge-localidades", str(fonte / "localidades.json"),
            "--origem-ibge-malha", str(fonte / "malha.geojson"),
            "--origem-cnae", str(fonte / "cnae_secoes.json"),
            "--origem-ipca", str(fonte / "ipca.json"),
            "--origem-caged", str(fonte / "caged"), *extra]
    return subprocess.run(args, cwd=RAIZ, env=env, capture_output=True, text=True)


@pytest.fixture(scope="session")
def base(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("lote")
    fonte = tmp / "fonte"
    gerar_fixture.gerar(fonte)
    saida = tmp / "saida"
    r = _rodar(tmp, fonte, saida)
    assert r.returncode == 0, r.stderr[-3000:]
    return tmp, fonte, saida


def test_lote_completo(base):
    _, _, saida = base
    m = json.loads((saida / "manifest.json").read_text())
    assert m["sintetico"] is True
    assert m["competencia_mais_recente"] == 202610
    for mod in ("ibge_localidades", "ibge_malhas", "ipca", "caged", "agregados"):
        assert m["modulos"][mod]["status"] == "ok", mod
    assert m["modulos"]["territorios"]["status"] == "desabilitado"
    assert all(r["ok"] for r in m["modulos"]["agregados"]["validacao"]["regras"])
    assert (saida / "geo" / "pi-municipios.geojson").exists()
    assert (saida / "quem" / "a202610.json").exists()
    assert (saida / "meta" / "conversao_codigos.csv").read_text().count("\n") == 225
    # o arquivo .7z de 202610 foi extraído e processado
    arqs = {a["arquivo"] for a in m["modulos"]["caged"]["arquivos"]}
    assert "CAGEDMOV202610.7z" in arqs


def test_sigilo_nos_arquivos(base):
    _, _, saida = base
    for arq in list((saida / "quem").glob("*.json")) + list((saida / "ocupacoes").rglob("*.json")):
        d = json.loads(arq.read_text())
        i, g = d["colunas"].index("n"), d["colunas"].index("grp")
        assert not [l for l in d["linhas"] if l[i] is not None and 0 < l[i] < 10 and l[g] != "ignorado"], arq
    for arq in (saida / "salario").glob("*.json"):
        d = json.loads(arq.read_text())
        i = d["colunas"].index("ns")
        assert all(l[i] >= 30 for l in d["linhas"]), arq


def test_mediana_calculada_dos_registros(base):
    """A mediana da UF deve ser a mediana direta dos registros elegíveis,
    não uma combinação de medianas municipais."""
    tmp, _, saida = base
    pq = sorted(str(p) for p in (tmp / "cache" / "caged" / "pi").glob("*.parquet"))
    con = duckdb.connect()
    lista = ", ".join(f"'{p}'" for p in pq)
    cols = ("competenciamov, municipio, secao, subclasse, saldomovimentacao, cbo2002ocupacao, graudeinstrucao, idade, "
            "horascontratuais, racacor, sexo, salario, indtrabintermitente, indtrabparcial, tipomovimentacao")
    linhas = con.execute(f"""
        with b as (select * from read_parquet([{lista}], union_by_name=true)),
        e as (select {cols} from b where tipo_arquivo in ('MOV','FOR') and competenciamov::int between 202411 and 202610
              except all select {cols} from b where tipo_arquivo='EXC' and competenciamov::int between 202411 and 202610)
        select competenciamov::int, salario, indtrabintermitente from e where saldomovimentacao='1'
          and competenciamov::int between 202511 and 202610""").fetchall()
    ipca = json.loads((saida / "meta" / "ipca.json").read_text())["serie"]
    base_i = ipca["202610"]
    sm = 1621.0 if True else None
    vals = []
    for comp, sal, inter in linhas:
        if not sal or inter == "1":
            continue
        v = float(sal.replace(".", "").replace(",", "."))
        smv = 1518.0 if comp < 202601 else 1621.0
        if v <= 0 or not (0.3 * smv <= v <= 100 * smv):
            continue
        vals.append(v * base_i / ipca[str(comp)])
    esperado = round(statistics.median(vals), 2)
    d = json.loads((saida / "salario" / "a202610.json").read_text())
    c = d["colunas"]
    pub = [l for l in d["linhas"] if l[c.index("geo")] == "22" and l[c.index("rec")] == "tot"
           and l[c.index("jornada")] == "todas" and l[c.index("dim")] == "_all"]
    assert len(pub) == 1
    assert pub[0][c.index("ns")] == len(vals)
    assert abs(pub[0][c.index("med")] - esperado) < 0.011
    del sm


def test_reexecucao_idempotente(base, tmp_path):
    tmp, fonte, saida = base
    copia = tmp_path / "saida"
    shutil.copytree(saida, copia)
    antes = _hashes(copia)
    r = _rodar(tmp, fonte, copia, "--forcar")
    assert r.returncode == 0, r.stderr[-2000:]
    assert _hashes(copia) == antes


def test_sem_competencia_nova(base, tmp_path):
    tmp, fonte, saida = base
    copia = tmp_path / "saida"
    shutil.copytree(saida, copia)
    antes = _hashes(copia)
    r = _rodar(tmp, fonte, copia)
    assert r.returncode == 0
    m = json.loads((copia / "manifest.json").read_text())
    assert "sem competência nova" in m["lotes"][0]["resultado"]["caged"]
    assert m["competencia_mais_recente"] == 202610
    assert _hashes(copia) == antes


@pytest.mark.parametrize("etapa", ["agregar", "validacao", "ipca", "referencias"])
def test_falha_simulada_preserva_versao(base, tmp_path, etapa):
    tmp, fonte, saida = base
    copia = tmp_path / "saida"
    shutil.copytree(saida, copia)
    antes = _hashes(copia)
    r = _rodar(tmp, fonte, copia, "--forcar", "--simular-falha", etapa)
    assert r.returncode == 3, r.stderr[-2000:]
    depois = _hashes(copia)
    assert depois == antes
    m = json.loads((copia / "manifest.json").read_text())
    assert m["lotes"][0]["falhas"]


def test_fonte_fora_do_ar_preserva(base, tmp_path):
    tmp, fonte, saida = base
    copia = tmp_path / "saida"
    shutil.copytree(saida, copia)
    antes = _hashes(copia)
    env = {**os.environ, "EPQ_CACHE": str(tmp / "cache"), "EPQ_STAGING": str(tmp_path / "st"), "EPQ_REF": str(tmp / "ref")}
    r = subprocess.run([sys.executable, "-m", "pipeline.run", "--saida", str(copia), "--etapas", "caged",
                        "--origem-caged", str(tmp_path / "nao-existe")], cwd=RAIZ, env=env, capture_output=True, text=True)
    assert r.returncode == 1
    assert _hashes(copia) == antes
    assert json.loads((copia / "manifest.json").read_text())["modulos"]["caged"]["status"] == "ok"


def test_codigo_desconhecido_bloqueia_publicacao(tmp_path, base):
    tmp, _, saida = base
    fonte = tmp_path / "fonte"
    gerar_fixture.gerar(fonte, codigo_invalido=True)
    copia = tmp_path / "saida"
    shutil.copytree(saida, copia)
    antes = _hashes(copia)
    env_tmp = tmp_path / "t"
    r = _rodar(env_tmp, fonte, copia, "--forcar")
    assert r.returncode == 3
    m = json.loads((copia / "manifest.json").read_text())
    assert m["modulos"]["agregados"]["status"] == "falhou_preservado"
    assert "códigos" in m["modulos"]["agregados"]["mensagem"]
    for k in [k for k in antes if k.split("/")[0] in ("quem", "salario", "ocupacoes", "serie")]:
        assert _hashes(copia)[k] == antes[k]
