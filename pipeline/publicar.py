"""Exportação dos agregados publicáveis, destaques e troca atômica da pasta pública."""
from __future__ import annotations

import logging
import shutil
from pathlib import Path

import duckdb

from .config import categorias, escrever_json

log = logging.getLogger("publicar")


def seguro(nome: str) -> str:
    """Nome de arquivo válido no Windows (sem ':')."""
    return nome.replace(":", "-")


def _tabela(con, sql: str, colunas: list[str]) -> dict:
    linhas = [list(r) for r in con.execute(sql).fetchall()]
    return {"colunas": colunas, "linhas": linhas}


def exportar(con: duckdb.DuckDBPyConnection, destino: Path, janelas: list[str]) -> dict:
    """Escreve quem/, ocupacoes/, salario/ e serie/. Retorna contagens."""
    for sub in ("quem", "ocupacoes", "salario", "serie"):
        shutil.rmtree(destino / sub, ignore_errors=True)
    n_arq = 0
    pers = [r[0] for r in con.execute("select distinct periodo from celulas order by 1").fetchall()]
    ordem = "order by geo, rec, dim, grp"
    for p in pers:
        escrever_json(destino / "quem" / f"{p}.json", _tabela(con, f"""
            select geo, rec, dim, grp, case when s then null else n end from celulas
            where periodo = '{p}' and (rec = 'tot' or rec like 'setor:%') {ordem}""", ["geo", "rec", "dim", "grp", "n"]))
        escrever_json(destino / "salario" / f"{p}.json", _tabela(con, f"""
            select geo, rec, jornada, dim, grp, ns, med from medianas_pub where periodo = '{p}'
            order by geo, rec, jornada, dim, grp""", ["geo", "rec", "jornada", "dim", "grp", "ns", "med"]))
        n_arq += 2
    for j in janelas:
        recs = [r[0] for r in con.execute(f"""select distinct rec from celulas where periodo='{j}'
                 and (rec like 'gg:%' or rec like 'sp:%' or rec='tot') order by 1""").fetchall()]
        for rec in recs:
            escrever_json(destino / "ocupacoes" / j / "rec" / f"{seguro(rec)}.json", _tabela(con, f"""
                select geo, dim, grp, case when s then null else n end from celulas
                where periodo='{j}' and rec='{rec}' order by geo, dim, grp""", ["geo", "dim", "grp", "n"]))
            n_arq += 1
        geos = [r[0] for r in con.execute(f"select distinct geo from celulas where periodo='{j}' order by 1").fetchall()]
        for g in geos:
            escrever_json(destino / "ocupacoes" / j / "geo" / f"{seguro(g)}.json", _tabela(con, f"""
                select rec, dim, grp, case when s then null else n end from celulas
                where periodo='{j}' and geo='{g}' and (rec like 'gg:%' or rec like 'sp:%' or rec='tot')
                order by rec, dim, grp""", ["rec", "dim", "grp", "n"]))
            n_arq += 1
    geos = [r[0] for r in con.execute("select distinct geo from celulas order by 1").fetchall()]
    for g in geos:
        escrever_json(destino / "serie" / f"{seguro(g)}.json", _tabela(con, f"""
            select periodo, rec, dim, grp, case when s then null else n end from celulas
            where geo='{g}' and periodo like 'm%' and (rec='tot' or rec like 'setor:%')
            order by periodo, rec, dim, grp""", ["periodo", "rec", "dim", "grp", "n"]))
        n_arq += 1
    return {"arquivos": n_arq, "periodos": pers}


def _valor(con, geo, per, rec, dim, grp):
    r = con.execute("""select case when s then null else n end from celulas
        where geo=? and periodo=? and rec=? and dim=? and grp=?""", [geo, per, rec, dim, grp]).fetchone()
    return None if r is None else r[0]


def _participacao(con, geo, per, rec, dim, grp):
    n = _valor(con, geo, per, rec, dim, grp)
    t = _valor(con, geo, per, rec, "_all", "_total")
    if t is None or t == 0:
        return None, n, t
    if n is None:
        existe = con.execute("select count(*) from celulas where geo=? and periodo=? and rec=? and dim=? and grp=?",
                             [geo, per, rec, dim, grp]).fetchone()[0]
        if existe:
            return None, None, t  # suprimido
        n = 0
    return n / t, n, t


def _rot_per(p: str) -> str:
    meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
    a, m = int(p[1:5]), int(p[5:7])
    if p.startswith("m"):
        return f"{meses[m - 1]}/{a}"
    ini_m, ini_a = (m % 12) + 1, a - (0 if m == 12 else 1)
    return f"{meses[ini_m - 1]}/{ini_a} a {meses[m - 1]}/{a}"


def destaques(con: duckdb.DuckDBPyConnection, comps: list[int], janelas: list[str], rotulos: dict) -> list[dict]:
    """Até três destaques descritivos calculados só com células divulgáveis."""
    out = []
    cat = categorias()["dimensoes"]
    rot_grp = {(d, g["id"]): g["rotulo"] for d, v in cat.items() for g in v["grupos"]}
    comps = sorted(comps)
    # 1) Participação das mulheres: mês mais recente vs mesmo mês do ano anterior
    if len(comps) >= 13:
        a, b = f"m{comps[-1]}", f"m{comps[-13]}"
        pa, na, ta = _participacao(con, "22", a, "tot", "sexo", "mulher")
        pb, nb, tb = _participacao(con, "22", b, "tot", "sexo", "mulher")
        if pa is not None and pb is not None:
            out.append({"id": "mulheres_mes", "indicador": "Participação das mulheres nas admissões",
                        "territorio": "Piauí", "periodo": _rot_per(a), "comparacao": f"mesmo mês do ano anterior ({_rot_per(b)})",
                        "valor": pa, "valor_comparacao": pb, "variacao_pp": (pa - pb) * 100,
                        "n": na, "denominador": ta, "n_comparacao": nb, "denominador_comparacao": tb,
                        "unidade": "% das admissões"})
    # 2) Maior variação de participação entre janelas de 12 meses (qualquer dimensão)
    if len(janelas) == 2:
        ant, atu = sorted(janelas)
        melhor = None
        for (dim, grp) in rot_grp:
            if grp == "ignorado":
                continue
            pa, na, ta = _participacao(con, "22", atu, "tot", dim, grp)
            pb, nb, tb = _participacao(con, "22", ant, "tot", dim, grp)
            if pa is None or pb is None:
                continue
            v = (pa - pb) * 100
            if melhor is None or abs(v) > abs(melhor["variacao_pp"]):
                melhor = {"id": "maior_variacao_12m",
                          "indicador": f"Participação nas admissões — {cat[dim]['rotulo']}: {rot_grp[(dim, grp)]}",
                          "territorio": "Piauí", "periodo": _rot_per(atu) + " (12 meses)",
                          "comparacao": f"12 meses anteriores ({_rot_per(ant)})", "valor": pa, "valor_comparacao": pb,
                          "variacao_pp": v, "n": na, "denominador": ta, "n_comparacao": nb,
                          "denominador_comparacao": tb, "unidade": "% das admissões", "dim": dim, "grp": grp}
        if melhor:
            out.append(melhor)
        # 3) Subgrupo de ocupação com maior aumento da participação das mulheres (denominador >= 100 nos dois períodos)
        recs = [r[0] for r in con.execute(f"""select distinct rec from celulas where periodo='{atu}' and rec like 'sp:%'
                 and rec <> 'sp:ign' and geo='22'""").fetchall()]
        melhor = None
        for rec in recs:
            pa, na, ta = _participacao(con, "22", atu, rec, "sexo", "mulher")
            pb, nb, tb = _participacao(con, "22", ant, rec, "sexo", "mulher")
            if None in (pa, pb) or ta < 100 or tb < 100:
                continue
            v = (pa - pb) * 100
            if melhor is None or v > melhor["variacao_pp"]:
                melhor = {"id": "ocupacao_mulheres_12m",
                          "indicador": f"Participação das mulheres nas admissões — ocupação {rotulos.get(rec, rec)}",
                          "territorio": "Piauí", "periodo": _rot_per(atu) + " (12 meses)",
                          "comparacao": f"12 meses anteriores ({_rot_per(ant)})", "valor": pa, "valor_comparacao": pb,
                          "variacao_pp": v, "n": na, "denominador": ta, "n_comparacao": nb,
                          "denominador_comparacao": tb, "unidade": "% das admissões na ocupação", "rec": rec}
        if melhor and melhor["variacao_pp"] > 0:
            out.append(melhor)
    return out[:3]


def trocar(novo: Path, publico: Path, anterior: Path) -> None:
    """Troca a pasta pública pela nova, guardando a anterior para rollback."""
    shutil.rmtree(anterior, ignore_errors=True)
    if publico.exists():
        shutil.move(str(publico), str(anterior))
    shutil.move(str(novo), str(publico))


def restaurar(publico: Path, anterior: Path) -> None:
    if anterior.exists():
        shutil.rmtree(publico, ignore_errors=True)
        shutil.move(str(anterior), str(publico))
