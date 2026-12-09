"""Referências territoriais e classificações: IBGE Localidades, Malhas,
CNAE (seções), territórios de desenvolvimento e tabela de conversão de códigos."""
from __future__ import annotations

import csv
import json
import os
import logging
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import yaml

from .config import CACHE, CONFIG, RAIZ, categorias, fontes

log = logging.getLogger("referencias")


def agora() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _ler_fonte(url: str, params: dict | None, local: Path | None, nome_cache: str) -> bytes:
    if local is not None:
        return local.read_bytes()
    from .rede import baixar_http
    return baixar_http(url, params, cache_nome=nome_cache)


def digito_verificador_ok(cod7: str) -> bool:
    """Confere apenas o formato: 7 dígitos, prefixo da UF."""
    return len(cod7) == 7 and cod7.isdigit()


def municipios(destino: Path, local: Path | None = None) -> dict:
    cfg = fontes()["ibge_localidades"]
    uf = fontes()["uf"]
    dados = json.loads(_ler_fonte(cfg["url"], None, local, "ibge_localidades_pi"))
    regras = []
    lista = sorted(({"codigo_ibge": str(m["id"]), "nome": m["nome"]} for m in dados), key=lambda x: x["codigo_ibge"])
    cods = [m["codigo_ibge"] for m in lista]
    esperado = int(os.environ.get("EPQ_MUNICIPIOS_ESPERADOS", uf["municipios_esperados"]))
    regras.append((f"{esperado} municípios", len(lista) == esperado, f"{len(lista)} recebidos"))
    regras.append(("códigos de 7 dígitos", all(digito_verificador_ok(c) for c in cods), ""))
    regras.append(("prefixo da UF 22", all(c.startswith(str(uf["codigo_ibge"])) for c in cods), ""))
    regras.append(("códigos únicos", len(set(cods)) == len(cods), ""))
    seis = [c[:6] for c in cods]
    regras.append(("conversão 6→7 dígitos sem colisão", len(set(seis)) == len(seis), ""))
    ok = all(r[1] for r in regras)
    if ok:
        destino.mkdir(parents=True, exist_ok=True)
        with open(destino / "municipios.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["codigo_ibge", "nome"])
            for m in lista:
                w.writerow([m["codigo_ibge"], m["nome"]])
        with open(destino / "conversao_codigos.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["fonte", "campo_fonte", "codigo_fonte", "codigo_ibge"])
            for c in cods:
                w.writerow(["novo_caged", "municipio", c[:6], c])
    return {
        "status": "ok" if ok else "falhou",
        "fonte": "IBGE — API de Localidades", "url": cfg["url"], "metodo": cfg["metodo"],
        "data_coleta": agora(), "linhas": len(lista),
        "validacao": {"ok": ok, "regras": [{"regra": r, "ok": o, "detalhe": d} for r, o, d in regras]},
        "lista": lista if ok else None,
    }


def malha(destino_geo: Path, codigos: list[str], local: Path | None = None) -> dict:
    cfg = fontes()["ibge_malhas"]
    bruto = _ler_fonte(cfg["url"], cfg["parametros"], local, "ibge_malha_pi")
    gj = json.loads(bruto)
    campo = cfg["campo_codigo"]
    feats = gj.get("features", [])
    for ft in feats:  # aceita 'codarea' (API v3) ou 'id' (cópias de teste)
        p = ft.get("properties") or {}
        cod = str(p.get(campo) or p.get("id") or ft.get("id") or "")
        ft["properties"] = {"cd": cod}
    cods_geo = sorted(ft["properties"]["cd"] for ft in feats)
    regras = [
        ("geometria para cada município da lista", set(cods_geo) == set(codigos),
         f"faltando={sorted(set(codigos) - set(cods_geo))} sobrando={sorted(set(cods_geo) - set(codigos))}"),
        ("uma feição por município", len(cods_geo) == len(set(cods_geo)), ""),
        ("tipos Polygon/MultiPolygon", all(ft["geometry"]["type"] in ("Polygon", "MultiPolygon") for ft in feats), ""),
    ]
    ok = all(r[1] for r in regras)
    info = {
        "fonte": "IBGE — API de Malhas (v3)", "url": cfg["url"], "parametros": cfg["parametros"],
        "metodo": cfg["metodo"], "data_coleta": agora(), "linhas": len(feats),
        "simplificacao": cfg["simplificacao"],
        "validacao": {"ok": ok, "regras": [{"regra": r, "ok": o, "detalhe": d} for r, o, d in regras]},
    }
    if not ok:
        info["status"] = "falhou"
        return info
    tmp = CACHE / "geo"
    tmp.mkdir(parents=True, exist_ok=True)
    entrada = tmp / "malha_pi_original.geojson"
    entrada.write_text(json.dumps(gj), encoding="utf-8")
    saida = tmp / "malha_pi_simplificada.geojson"
    mapshaper = RAIZ / "node_modules" / "mapshaper" / "bin" / "mapshaper"
    node = shutil.which("node")
    if not mapshaper.exists() or not node:
        raise RuntimeError("mapshaper/node não encontrados: instale o Node.js e rode 'npm ci' antes do pipeline")
    s = cfg["simplificacao"]
    subprocess.run([node, str(mapshaper), str(entrada), "-simplify", s["percentual_mantido"], "keep-shapes",
                    "-o", f"precision={s['precisao']}", "format=geojson", str(saida)],
                   check=True, capture_output=True)
    simpl = json.loads(saida.read_text(encoding="utf-8"))
    simpl["features"].sort(key=lambda f: f["properties"]["cd"])
    simpl["versao"] = {"fonte": cfg["url"], "simplificacao": s}  # data de coleta fica no manifesto
    destino_geo.parent.mkdir(parents=True, exist_ok=True)
    destino_geo.write_text(json.dumps(simpl, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    info["status"] = "ok"
    info["bytes_publicados"] = destino_geo.stat().st_size
    return info


def cnae_secoes(local: Path | None = None) -> dict:
    """Rótulos das seções CNAE 2.0 pela API CNAE do IBGE."""
    url = "https://servicodados.ibge.gov.br/api/v2/cnae/secoes"
    try:
        dados = json.loads(_ler_fonte(url, None, local, "ibge_cnae_secoes"))
        rotulos = {str(s["id"]): s["descricao"].strip().capitalize() for s in dados}
        ok = len(rotulos) >= 21
        return {"status": "ok" if ok else "falhou", "fonte": "IBGE — API CNAE v2", "url": url,
                "metodo": "API REST JSON", "data_coleta": agora(), "linhas": len(rotulos),
                "rotulos": rotulos if ok else {},
                "validacao": {"ok": ok, "regras": [{"regra": "21 seções", "ok": ok, "detalhe": str(len(rotulos))}]}}
    except Exception as e:  # noqa: BLE001
        return {"status": "indisponivel", "fonte": "IBGE — API CNAE v2", "url": url, "mensagem": str(e),
                "rotulos": {}, "validacao": {"ok": False, "regras": []}}


def cbo_subgrupos_principais() -> dict:
    """Rótulos dos subgrupos principais da CBO 2002, se o arquivo oficial
    tiver sido colocado em config/cbo/ (ver docs/fontes.md)."""
    arq = CONFIG / "cbo" / "CBO2002 - Subgrupo Principal.csv"
    if not arq.exists():
        return {"status": "indisponivel", "rotulos": {},
                "mensagem": "Arquivo oficial da estrutura CBO 2002 não incluído; os subgrupos aparecem pelo código.",
                "como_habilitar": "Baixe a estrutura da CBO 2002 no site oficial do MTE e salve "
                                  "'CBO2002 - Subgrupo Principal.csv' em config/cbo/."}
    bruto = arq.read_bytes()
    texto = None
    for enc in ("utf-8", "latin-1"):
        try:
            texto = bruto.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    rot = {}
    for linha in csv.reader(texto.splitlines(), delimiter=";"):
        if len(linha) >= 2 and linha[0].strip().isdigit():
            rot[linha[0].strip().zfill(2)] = linha[1].strip()
    return {"status": "ok" if rot else "falhou", "rotulos": rot, "fonte": "MTE — Estrutura CBO 2002 (arquivo oficial)",
            "linhas": len(rot)}


def territorios(codigos: list[str]) -> dict:
    pasta = CONFIG / "territorios"
    comp, ref = pasta / "composicao.csv", pasta / "referencia.yaml"
    motivo_padrao = ("Composição municipal dos Territórios de Desenvolvimento não verificada na fonte "
                     "oficial do Estado do Piauí; o filtro fica desabilitado e o recorte é municipal.")
    if not comp.exists() or not ref.exists():
        return {"status": "desabilitado", "mensagem": motivo_padrao,
                "como_habilitar": "Ver config/territorios/README.md"}
    meta = yaml.safe_load(ref.read_text(encoding="utf-8")) or {}
    with open(comp, encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    cods = [r["codigo_ibge"].strip() for r in linhas]
    regras = [
        ("referência completa (fonte, url, data_consulta, cobertura)",
         all(meta.get(k) for k in ("fonte", "url", "data_consulta", "cobertura")), ""),
        ("todos os municípios da lista oficial", len(set(cods)) == len(codigos), f"{len(set(cods))}"),
        ("cada município em exatamente um território", len(cods) == len(set(cods)), ""),
        ("códigos existentes no IBGE", set(cods) == set(codigos), f"diferença={sorted(set(cods) ^ set(codigos))[:10]}"),
        ("território com id e nome", all(r.get("territorio_id") and r.get("territorio_nome") for r in linhas), ""),
    ]
    ok = all(r[1] for r in regras)
    out = {"status": "ok" if ok else "desabilitado",
           "validacao": {"ok": ok, "regras": [{"regra": r, "ok": o, "detalhe": d} for r, o, d in regras]},
           "referencia": meta}
    if ok:
        out["mapa"] = {r["codigo_ibge"].strip(): r["territorio_id"].strip() for r in linhas}
        out["nomes"] = {r["territorio_id"].strip(): r["territorio_nome"].strip() for r in linhas}
    else:
        out["mensagem"] = "Composição informada não passou na validação; filtro territorial desabilitado."
    return out


def copiar_ref_publica(ref_dir: Path, meta_dir: Path) -> None:
    meta_dir.mkdir(parents=True, exist_ok=True)
    for nome in ("municipios.csv", "conversao_codigos.csv"):
        if (ref_dir / nome).exists():
            shutil.copyfile(ref_dir / nome, meta_dir / nome)


def rotulos_setores() -> list[dict]:
    return [{"id": s["id"], "rotulo": s["rotulo"], "secoes": s["secoes"]} for s in categorias()["setores"]]
