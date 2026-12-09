"""Regras de validação dos agregados e dos arquivos publicados."""
from __future__ import annotations

import json
from pathlib import Path

import duckdb


def _r(regra: str, ok: bool, detalhe="") -> dict:
    return {"regra": regra, "ok": bool(ok), "detalhe": str(detalhe)}


def validar_cubos(con: duckdb.DuckDBPyConnection, codigos: list[str], info: dict, minimo: int, minimo_med: int,
                  tem_td: bool) -> list[dict]:
    regras = []
    q = lambda s: con.execute(s).fetchone()[0]  # noqa: E731
    regras.append(_r("códigos de sexo, raça/cor e escolaridade reconhecidos", not info.get("codigos_desconhecidos"),
                     info.get("codigos_desconhecidos")))
    dup = q("select count(*) from (select nivel, geo, periodo, rec, dim, grp, count(*) c from celulas group by all having c > 1)")
    regras.append(_r("sem chaves duplicadas nas contagens", dup == 0, dup))
    dupm = q("select count(*) from (select nivel, geo, periodo, rec, dim, grp, jornada, count(*) c from medianas group by all having c > 1)")
    regras.append(_r("sem chaves duplicadas nas medianas", dupm == 0, dupm))
    fora = q(f"""select count(*) from (select distinct geo from celulas where nivel='mun' and geo <> 'ni:22')
               where geo not in ({', '.join("'" + c + "'" for c in codigos)})""")
    regras.append(_r("municípios pertencem à lista oficial do IBGE", fora == 0, fora))
    soma_grp = q("""select count(*) from (
        select c.nivel, c.geo, c.periodo, c.rec, c.dim, sum(c.n) soma, max(t.n) tot from celulas c
        join celulas t on t.nivel=c.nivel and t.geo=c.geo and t.periodo=c.periodo and t.rec=c.rec and t.dim='_all'
        where c.dim <> '_all' group by all having soma <> tot)""")
    regras.append(_r("totalização: grupos somam o total em cada dimensão", soma_grp == 0, soma_grp))
    soma_geo = q("""select count(*) from (
        select periodo, rec, dim, grp, sum(n) filter (where nivel='mun') sm, max(n) filter (where nivel='uf') su
        from celulas group by periodo, rec, dim, grp having sm <> su)""")
    regras.append(_r("totalização: municípios somam a UF", soma_geo == 0, soma_geo))
    soma_set = q("""select count(*) from (
        select nivel, geo, periodo, dim, grp, sum(n) filter (where rec like 'setor:%') ss, max(n) filter (where rec='tot') st
        from celulas group by nivel, geo, periodo, dim, grp having ss <> st)""")
    regras.append(_r("totalização: setores somam o total", soma_set == 0, soma_set))
    soma_gg = q("""select count(*) from (
        select nivel, geo, periodo, dim, grp, sum(n) filter (where rec like 'gg:%') sg, max(n) filter (where rec='tot') st
        from celulas where periodo like 'a%' group by nivel, geo, periodo, dim, grp having sg <> st)""")
    regras.append(_r("totalização: grandes grupos CBO somam o total", soma_gg == 0, soma_gg))
    soma_mes = q("""select count(*) from (
        select c.nivel, c.geo, c.rec, c.dim, c.grp, p.periodo, sum(c.n) sm
        from celulas c join per p on c.periodo = 'm'||p.comp and p.janela group by all) x
        join celulas j on j.nivel=x.nivel and j.geo=x.geo and j.rec=x.rec and j.dim=x.dim and j.grp=x.grp and j.periodo=x.periodo
        where x.sm <> j.n""")
    regras.append(_r("totalização: meses somam a janela de 12 meses", soma_mes == 0, soma_mes))
    if tem_td:
        soma_td = q("""select count(*) from (
            select periodo, rec, dim, grp, sum(n) filter (where nivel='td') s1, max(n) filter (where nivel='uf') s2
            from celulas group by periodo, rec, dim, grp having s1 > s2)""")
        regras.append(_r("totalização: territórios não excedem a UF", soma_td == 0, soma_td))
    neg = q("select count(*) from celulas where n <= 0")
    regras.append(_r("contagens positivas (zeros não são armazenados)", neg == 0, neg))
    pub_peq = q(f"select count(*) from celulas where not s and n < {minimo} and grp <> 'ignorado'")
    regras.append(_r(f"sigilo: nenhuma contagem publicada entre 1 e {minimo - 1} (exceto 'ignorado')", pub_peq == 0, pub_peq))
    um = q("""with st as (select e.eq, c.s from eq e join celulas c using (id))
              select count(*) from (select eq from st group by eq having sum(case when s then 1 else 0 end) = 1)""")
    regras.append(_r("sigilo: nenhuma relação aditiva com uma única supressão", um == 0, um))
    med_peq = q(f"select count(*) from medianas_pub where ns < {minimo_med}")
    regras.append(_r(f"sigilo: medianas só com {minimo_med}+ salários válidos", med_peq == 0, med_peq))
    unid = q("select count(*) from medianas_pub where med is null or med <= 0")
    regras.append(_r("unidade: medianas em R$ positivos", unid == 0, unid))
    return regras


def validar_arquivos(raiz: Path, minimo: int) -> list[dict]:
    """Confere os arquivos publicados (pode rodar sem DuckDB, no deploy)."""
    regras = []
    manifesto = raiz / "manifest.json"
    regras.append(_r("manifest.json existe", manifesto.exists()))
    if not manifesto.exists():
        return regras
    m = json.loads(manifesto.read_text(encoding="utf-8"))
    regras.append(_r("manifesto com módulos", isinstance(m.get("modulos"), dict)))
    for arq in sorted((raiz).rglob("*.json")):
        try:
            d = json.loads(arq.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            regras.append(_r(f"JSON válido: {arq.relative_to(raiz)}", False, e))
            continue
        if isinstance(d, dict) and "colunas" in d and "linhas" in d:
            cols = d["colunas"]
            ok_larg = all(len(l) == len(cols) for l in d["linhas"])
            regras.append(_r(f"esquema: {arq.relative_to(raiz)}", ok_larg))
            if "n" in cols:
                i = cols.index("n")
                ig = cols.index("grp") if "grp" in cols else None
                peq = sum(1 for l in d["linhas"] if l[i] is not None and 0 < l[i] < minimo
                          and (ig is None or l[ig] != "ignorado"))
                if peq:
                    regras.append(_r(f"sigilo: {arq.relative_to(raiz)}", False, f"{peq} células < {minimo}"))
            chave = [c for c in cols if c not in ("n", "ns", "med")]
            idx = [cols.index(c) for c in chave]
            chaves = [tuple(l[i] for i in idx) for l in d["linhas"]]
            if len(chaves) != len(set(chaves)):
                regras.append(_r(f"sem duplicatas: {arq.relative_to(raiz)}", False))
    return regras
