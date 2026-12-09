"""Orquestrador do lote de atualização.

Uso:
    python -m pipeline.run                      # todas as etapas, fontes oficiais
    python -m pipeline.run --etapas caged,agregar --forcar
    python -m pipeline.run --verificar-build    # roda 'npm run build' antes de confirmar

Códigos de saída:
    0  lote concluído (com ou sem competência nova)
    1  falha: nada foi publicado, a versão pública anterior foi preservada
    3  publicado parcialmente: módulos que falharam mantêm a versão anterior
"""
from __future__ import annotations

import argparse
import csv
import json
import logging
import shutil
import subprocess
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path

import duckdb

from . import agregar, caged, ipca, publicar, referencias, validar
from .config import CACHE, DADOS_PUBLICOS, RAIZ, REF, STAGING, categorias, escrever_json, fontes, ler_json

log = logging.getLogger("run")
ETAPAS = ["referencias", "ipca", "caged", "agregar"]


def agora() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def manifesto_base() -> dict:
    return {
        "projeto": "Emprego para Quem?",
        "autoria": "Projeto independente de Lara Beatriz de Carvalho Silva",
        "sintetico": False,
        "competencia_mais_recente": None,
        "ultima_coleta_bem_sucedida": None,
        "gerado_em": None,
        "modulos": {
            "ibge_localidades": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "ibge_malhas": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "cnae": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "cbo": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "territorios": {"status": "desabilitado", "mensagem": "Composição não verificada."},
            "ipca": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "caged": {"status": "indisponivel", "mensagem": "Ainda não coletado."},
            "agregados": {"status": "indisponivel", "mensagem": "Ainda não gerado."},
        },
        "lotes": [],
    }


def ler_municipios(saida: Path | None = None) -> list[dict]:
    """Lista de municípios da última coleta válida: data/ref ou, se ausente
    (por exemplo num executor novo do GitHub Actions), a versão publicada."""
    arq = REF / "municipios.csv"
    if arq.exists():
        with open(arq, encoding="utf-8") as f:
            return list(csv.DictReader(f))
    if saida is not None:
        return ler_json(saida / "meta" / "municipios.json", []) or []
    return []


def meta_dimensoes(novo: Path, man: dict, sp_rotulos: dict, cnae: dict) -> None:
    cat = categorias()
    dims = [{"id": k, "rotulo": v["rotulo"],
             "grupos": [{"id": g["id"], "rotulo": g["rotulo"], "cor": g["cor"], "ignorado": bool(g.get("ignorado"))}
                        for g in v["grupos"]]} for k, v in cat["dimensoes"].items()]
    setores = [{"id": s["id"], "rotulo": s["rotulo"], "secoes": s["secoes"],
                "secoes_rotulos": {x: cnae.get(x) for x in s["secoes"] if cnae.get(x)}} for s in cat["setores"]]
    setores.append({"id": "nao_identificado", "rotulo": "Setor não identificado", "secoes": []})
    gg = [{"id": k, "rotulo": v} for k, v in cat["cbo_grandes_grupos"].items()] + [{"id": "ign", "rotulo": "Ocupação não identificada"}]
    escrever_json(novo / "meta" / "dimensoes.json", {
        "dimensoes": dims, "setores": setores, "cbo_grandes_grupos": gg, "cbo_subgrupos_rotulos": sp_rotulos,
        "sigilo": cat["sigilo"], "salario": cat["salario"], "jornada": cat["jornada"],
    })


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--etapas", default=",".join(ETAPAS))
    ap.add_argument("--saida", type=Path, default=DADOS_PUBLICOS)
    ap.add_argument("--forcar", action="store_true", help="reprocessa mesmo sem competência nova")
    ap.add_argument("--verificar-build", action="store_true")
    ap.add_argument("--sintetico", action="store_true", help="marca o lote como dados sintéticos de teste")
    ap.add_argument("--simular-falha", choices=ETAPAS + ["validacao"], default=None)
    ap.add_argument("--inicializar", action="store_true",
                    help="cria o manifesto inicial (módulos indisponíveis) e meta/dimensoes.json, sem acessar a rede")
    ap.add_argument("--origem-ibge-localidades", type=Path)
    ap.add_argument("--origem-ibge-malha", type=Path)
    ap.add_argument("--origem-cnae", type=Path)
    ap.add_argument("--origem-ipca", type=Path)
    ap.add_argument("--origem-caged", type=Path)
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    etapas = [e.strip() for e in a.etapas.split(",") if e.strip()]
    saida: Path = a.saida
    if a.inicializar:
        man = manifesto_base()
        man["gerado_em"] = agora()
        for k in ("ibge_localidades", "ibge_malhas", "cnae", "ipca", "caged", "agregados"):
            man["modulos"][k]["mensagem"] = ("Ainda não coletado. A primeira execução do workflow "
                                             "'Atualizar dados e publicar' no GitHub Actions faz a coleta nas fontes oficiais.")
        man["modulos"]["cbo"] = referencias.cbo_subgrupos_principais()
        man["modulos"]["cbo"].pop("rotulos", None)
        man["modulos"]["territorios"] = {k: v for k, v in referencias.territorios([]).items() if k not in ("mapa", "nomes")}
        saida.mkdir(parents=True, exist_ok=True)
        escrever_json(saida / "manifest.json", man)
        meta_dimensoes(saida, man, {}, {})
        return 0
    man = ler_json(saida / "manifest.json") or manifesto_base()
    for k, v in manifesto_base()["modulos"].items():
        man["modulos"].setdefault(k, v)
    novo = STAGING / "novo"
    shutil.rmtree(novo, ignore_errors=True)
    if saida.exists():
        shutil.copytree(saida, novo)
    else:
        novo.mkdir(parents=True)
    lote = {"inicio": agora(), "etapas": etapas, "resultado": {}, "sintetico": a.sintetico}
    falhas, mudou = [], False
    mods = man["modulos"]

    def falhar(modulo: str, etapa: str, e: Exception):
        anterior = mods.get(modulo, {})
        status_ant = anterior.get("status")
        mods[modulo] = {**anterior, "status": "falhou_preservado" if status_ant == "ok" else "indisponivel",
                        "ultima_falha": agora(), "mensagem": f"{type(e).__name__}: {e}"}
        falhas.append(etapa)
        lote["resultado"][etapa] = f"falhou: {e}"
        log.error("etapa %s falhou: %s\n%s", etapa, e, traceback.format_exc())

    def simular(etapa):
        if a.simular_falha == etapa:
            raise RuntimeError(f"falha simulada na etapa '{etapa}'")

    municipios = ler_municipios(saida)
    cnae_rot, sp_rot = {}, {}
    terr = None
    # ---------------- referências
    if "referencias" in etapas:
        try:
            simular("referencias")
            r = referencias.municipios(REF, a.origem_ibge_localidades)
            lista = r.pop("lista")
            if r["status"] != "ok":
                raise RuntimeError(f"validação de municípios falhou: {r['validacao']}")
            municipios = lista
            mods["ibge_localidades"] = r
            mudou = True
        except Exception as e:  # noqa: BLE001
            falhar("ibge_localidades", "referencias:municipios", e)
        if municipios:
            escrever_json(novo / "meta" / "municipios.json", municipios)
            referencias.copiar_ref_publica(REF, novo / "meta")
            try:
                r = referencias.malha(novo / "geo" / "pi-municipios.geojson",
                                      [m["codigo_ibge"] for m in municipios], a.origem_ibge_malha)
                if r["status"] != "ok":
                    raise RuntimeError(f"validação da malha falhou: {json.dumps(r['validacao'], ensure_ascii=False)}")
                mods["ibge_malhas"] = r
            except Exception as e:  # noqa: BLE001
                falhar("ibge_malhas", "referencias:malha", e)
        c = referencias.cnae_secoes(a.origem_cnae)
        cnae_rot = c.pop("rotulos")
        if c["status"] == "ok":
            mods["cnae"] = c
            escrever_json(novo / "meta" / "cnae_secoes.json", cnae_rot)
        else:
            mods["cnae"] = {**mods.get("cnae", {}), **c, "status": "indisponivel" if not mods.get("cnae", {}).get("status") == "ok" else "falhou_preservado"}
        cb = referencias.cbo_subgrupos_principais()
        sp_rot = cb.pop("rotulos")
        mods["cbo"] = cb
        t = referencias.territorios([m["codigo_ibge"] for m in municipios])
        terr = t.pop("mapa", None)
        nomes = t.pop("nomes", None)
        mods["territorios"] = t
        if terr:
            escrever_json(novo / "meta" / "territorios.json", [{"id": k, "nome": v} for k, v in sorted(nomes.items())])
            escrever_json(novo / "meta" / "municipio_territorio.json", terr)
        else:
            (novo / "meta" / "territorios.json").unlink(missing_ok=True)
    else:
        cnae_rot = ler_json(novo / "meta" / "cnae_secoes.json", {}) or {}
        sp_rot = (ler_json(novo / "meta" / "dimensoes.json", {}) or {}).get("cbo_subgrupos_rotulos", {})
        terr = ler_json(novo / "meta" / "municipio_territorio.json")
    meta_dimensoes(novo, man, sp_rot, cnae_rot)

    # ---------------- IPCA
    serie_ipca = (ler_json(novo / "meta" / "ipca.json") or {}).get("serie")
    if "ipca" in etapas:
        try:
            simular("ipca")
            r = ipca.coletar(a.origem_ipca)
            if r["status"] != "ok":
                raise RuntimeError(f"validação IPCA falhou: {r['validacao']}")
            serie_ipca = r.pop("serie")
            escrever_json(novo / "meta" / "ipca.json", {"serie": serie_ipca, "tabela": 1737, "variavel": 2266,
                                                        "unidade": r["unidade"], "formula": r["formula"]})
            mods["ipca"] = r
        except Exception as e:  # noqa: BLE001
            falhar("ipca", "ipca", e)

    # ---------------- Caged
    coleta = None
    if "caged" in etapas:
        origem = None
        try:
            simular("caged")
            origem = caged.OrigemCaged(a.origem_caged)
            atual = mods.get("caged", {}).get("competencia_mais_recente") if mods.get("caged", {}).get("status") == "ok" else None
            coleta = caged.coletar(origem, atual, a.forcar)
            if not coleta["novidade"]:
                lote["resultado"]["caged"] = f"sem competência nova (mais recente: {coleta['competencia_mais_recente']})"
                mods["caged"]["ultima_verificacao"] = agora()
            else:
                CACHE.mkdir(parents=True, exist_ok=True)
                (CACHE / "caged" / "ultimo_lote.json").write_text(json.dumps(coleta))
                mods["caged"] = {
                    "status": "ok", "fonte": "MTE/PDET — microdados do Novo Caged",
                    "url": fontes()["caged"]["pagina_oficial"], "metodo": fontes()["caged"]["metodo"],
                    "origem": coleta["origem"], "data_coleta": agora(),
                    "competencia_mais_recente": coleta["competencia_mais_recente"],
                    "competencias": coleta["competencias"],
                    "arquivos": [{k: v for k, v in x.items() if k != "cache"} for x in coleta["arquivos"]],
                    "linhas": sum(x["linhas_uf"] for x in coleta["arquivos"]),
                }
                lote["resultado"]["caged"] = f"{len(coleta['arquivos'])} arquivos"
        except Exception as e:  # noqa: BLE001
            falhar("caged", "caged", e)
            coleta = None
        finally:
            if origem:
                origem.fechar()

    # ---------------- Agregação
    precisa = "agregar" in etapas and (a.forcar or (coleta and coleta.get("novidade")) or
                                       mods.get("agregados", {}).get("status") != "ok")
    if "agregar" in etapas and not precisa:
        lote["resultado"]["agregar"] = "nada a fazer"
    elif precisa:
        try:
            simular("agregar")
            if coleta is None or not coleta.get("novidade"):
                ult = CACHE / "caged" / "ultimo_lote.json"
                if not ult.exists():
                    raise RuntimeError("não há microdados do Caged no cache; rode a etapa 'caged'")
                coleta = json.loads(ult.read_text())
            if not serie_ipca:
                raise RuntimeError("IPCA indisponível: salários reais não podem ser calculados")
            if not municipios:
                raise RuntimeError("lista de municípios indisponível")
            mes_base = ipca.escolher_mes_base(serie_ipca, coleta["competencia_mais_recente"])
            ctx = agregar.Contexto(coleta["parquets"], coleta["competencias"], municipios, terr, serie_ipca, mes_base)
            con = duckdb.connect()
            info = agregar.preparar(con, ctx)
            janelas = agregar.cubos(con, ctx)
            agregar.equacoes(con, terr is not None)
            cat = categorias()
            sig = agregar.sigilo(con, cat["sigilo"]["minimo_contagem"])
            agregar.sigilo_medianas(con, cat["sigilo"]["minimo_mediana"])
            regras = validar.validar_cubos(con, [m["codigo_ibge"] for m in municipios], info,
                                           cat["sigilo"]["minimo_contagem"], cat["sigilo"]["minimo_mediana"], terr is not None)
            if a.simular_falha == "validacao":
                regras.append({"regra": "falha simulada de validação", "ok": False, "detalhe": ""})
            if not all(r["ok"] for r in regras):
                raise RuntimeError("validação dos agregados falhou: " +
                                   "; ".join(f"{r['regra']} ({r['detalhe']})" for r in regras if not r["ok"]))
            exp = publicar.exportar(con, novo, janelas)
            rot = {f"sp:{k}": f"{k} — {v}" for k, v in sp_rot.items()}
            rot.update({f"sp:{k}": f"subgrupo principal {k}" for k in
                        [r[0][3:] for r in con.execute("select distinct rec from celulas where rec like 'sp:%'").fetchall()]
                        if f"sp:{k}" not in rot})
            dest = publicar.destaques(con, coleta["competencias"], janelas, rot)
            escrever_json(novo / "destaques.json", {"competencia": coleta["competencia_mais_recente"], "itens": dest})
            escrever_json(novo / "meta" / "periodos.json", {
                "periodos": exp["periodos"], "janelas": janelas, "mes_base_ipca": mes_base,
                "competencia_mais_recente": coleta["competencia_mais_recente"]})
            mods["agregados"] = {"status": "ok", "data_geracao": agora(), "info": info, "sigilo": sig,
                                 "validacao": {"ok": True, "regras": regras}, "arquivos": exp["arquivos"],
                                 "mes_base_ipca": mes_base, "territorios_habilitados": terr is not None}
            man["competencia_mais_recente"] = coleta["competencia_mais_recente"]
            mudou = True
            con.close()
        except Exception as e:  # noqa: BLE001
            falhar("agregados", "agregar", e)
            # descarta arquivos parciais desta etapa, restaurando a versão anterior
            for sub in ("quem", "ocupacoes", "salario", "serie"):
                shutil.rmtree(novo / sub, ignore_errors=True)
                if (saida / sub).exists():
                    shutil.copytree(saida / sub, novo / sub)
            for arq in ("destaques.json", "meta/periodos.json"):
                (novo / arq).unlink(missing_ok=True)
                if (saida / arq).exists():
                    shutil.copyfile(saida / arq, novo / arq)

    # ---------------- validação final dos arquivos e troca
    man["sintetico"] = bool(a.sintetico) or man.get("sintetico", False) and "caged" not in etapas
    man["gerado_em"] = agora()
    if not falhas:
        man["ultima_coleta_bem_sucedida"] = agora()
    lote["fim"] = agora()
    lote["falhas"] = falhas
    man["lotes"] = ([lote] + man.get("lotes", []))[:20]
    escrever_json(novo / "manifest.json", man)
    regras_arq = validar.validar_arquivos(novo, categorias()["sigilo"]["minimo_contagem"])
    ruins = [r for r in regras_arq if not r["ok"]]
    if ruins:
        log.error("validação dos arquivos falhou: %s", ruins)
        shutil.rmtree(novo, ignore_errors=True)
        return 1
    etapas_ok = [e for e in etapas if not any(f.startswith(e) for f in falhas)]
    if falhas and not etapas_ok:
        log.error("todas as etapas falharam; versão pública preservada")
        shutil.rmtree(novo, ignore_errors=True)
        return 1
    anterior = STAGING / "anterior"
    publicar.trocar(novo, saida, anterior)
    if a.verificar_build:
        r = subprocess.run([shutil.which("npm") or "npm", "run", "build"], cwd=RAIZ)
        if r.returncode != 0:
            log.error("build falhou; restaurando versão anterior")
            publicar.restaurar(saida, anterior)
            return 1
    log.info("lote concluído; falhas=%s", falhas)
    return 3 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
