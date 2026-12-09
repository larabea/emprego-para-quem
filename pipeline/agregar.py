"""Agregação das admissões do Novo Caged em cubos publicáveis, com regra de
sigilo para células pequenas.

Unidade de análise: admissão (registro com saldomovimentacao = 1).
Nenhuma mediana territorial é derivada de medianas municipais: toda mediana
é calculada diretamente sobre os registros elegíveis da combinação.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path

import duckdb

from .config import categorias, salario_minimo

log = logging.getLogger("agregar")

COLUNAS_CASAMENTO = [  # usadas para casar exclusões (CAGEDEXC) com movimentações
    "competenciamov", "municipio", "secao", "subclasse", "saldomovimentacao", "cbo2002ocupacao",
    "graudeinstrucao", "idade", "horascontratuais", "racacor", "sexo", "salario",
    "indtrabintermitente", "indtrabparcial", "tipomovimentacao",
]


@dataclass
class Contexto:
    parquets: list[str]
    competencias: list[int]
    municipios: list[dict]           # [{codigo_ibge, nome}]
    territorios: dict | None         # {codigo_ibge: territorio_id} ou None
    ipca: dict[str, float]           # AAAAMM -> índice
    mes_base: int
    info: dict = field(default_factory=dict)


def _lit(v) -> str:
    return "'" + str(v).replace("'", "''") + "'"


def _case_codigos(expr: str, grupos: list[dict]) -> str:
    partes = []
    ignorado = next((g["id"] for g in grupos if g.get("ignorado")), "ignorado")
    for g in grupos:
        cods = ", ".join(_lit(c) for c in g.get("codigos", []))
        if cods:
            partes.append(f"WHEN {expr} IN ({cods}) THEN {_lit(g['id'])}")
    return f"CASE WHEN {expr} IS NULL THEN {_lit(ignorado)} {' '.join(partes)} ELSE '__desconhecido__' END"


def _case_idade(expr: str, grupos: list[dict]) -> str:
    partes = [f"WHEN {expr} BETWEEN {g['min']} AND {g['max']} THEN {_lit(g['id'])}" for g in grupos if "min" in g]
    return f"CASE {' '.join(partes)} ELSE 'ignorado' END"


def periodos(comps: list[int]) -> tuple[list[str], dict[str, list[int]]]:
    """Retorna (lista de períodos, membros). Mensais 'mAAAAMM' e janelas
    móveis de 12 meses 'aAAAAMM' (terminadas no mês indicado)."""
    comps = sorted(comps)
    membros: dict[str, list[int]] = {f"m{c}": [c] for c in comps}
    if len(comps) >= 12:
        membros[f"a{comps[-1]}"] = comps[-12:]
    if len(comps) >= 24:
        membros[f"a{comps[-13]}"] = comps[-24:-12]
    return sorted(membros), membros


def preparar(con: duckdb.DuckDBPyConnection, ctx: Contexto) -> dict:
    cat = categorias()
    lista = ", ".join(_lit(p) for p in ctx.parquets)
    con.execute(f"create or replace table bruto as select * from read_parquet([{lista}], union_by_name=true)")
    comps = ", ".join(str(c) for c in ctx.competencias)
    con.execute(f"""
        create or replace table mov as
        select * from bruto
        where tipo_arquivo in ('MOV','FOR') and try_cast(competenciamov as int) in ({comps})""")
    con.execute(f"""
        create or replace table exc as
        select * from bruto
        where tipo_arquivo = 'EXC' and try_cast(competenciamov as int) in ({comps})""")
    cols = ", ".join(COLUNAS_CASAMENTO)
    con.execute(f"create or replace table elegiveis as select {cols} from mov except all select {cols} from exc")
    n_mov = con.execute("select count(*) from mov").fetchone()[0]
    n_exc = con.execute("select count(*) from exc").fetchone()[0]
    n_eleg = con.execute("select count(*) from elegiveis").fetchone()[0]
    exc_casadas = n_mov - n_eleg
    info = {"registros_mov_for": n_mov, "registros_exc": n_exc, "exclusoes_casadas": exc_casadas,
            "exclusoes_sem_par": n_exc - exc_casadas, "registros_elegiveis": n_eleg}

    # Tabelas auxiliares
    con.execute("create or replace table muni(codigo_ibge varchar, cod6 varchar, td varchar)")
    con.executemany("insert into muni values (?, ?, ?)", [
        (m["codigo_ibge"], m["codigo_ibge"][:6], (ctx.territorios or {}).get(m["codigo_ibge"]))
        for m in ctx.municipios])
    con.execute("create or replace table ipca(comp int, indice double)")
    con.executemany("insert into ipca values (?, ?)", [(int(k), v) for k, v in ctx.ipca.items()])
    base = ctx.ipca[str(ctx.mes_base)]
    sms = salario_minimo()
    con.execute("create or replace table sm(inicio int, fim int, valor double)")
    con.executemany("insert into sm values (?, ?, ?)", [
        (s.inicio, (sms[i + 1].inicio - 1) if i + 1 < len(sms) else 999912, s.valor) for i, s in enumerate(sms)])
    con.execute("create or replace table setor_map(secao varchar, setor varchar)")
    con.executemany("insert into setor_map values (?, ?)", [(sec, s["id"]) for s in cat["setores"] for sec in s["secoes"]])

    d = cat["dimensoes"]
    sal, jor, adm = cat["salario"], cat["jornada"], cat["admissao"]
    norm = "cast(try_cast({c} as int) as varchar)"
    salario_num = ("try_cast(case when salario like '%,%' then replace(replace(salario, '.', ''), ',', '.') "
                   "else salario end as double)")
    con.execute(f"""
        create or replace table adm as
        with base as (
            select e.*,
                try_cast(e.competenciamov as int) as comp,
                {salario_num} as sal_nom,
                try_cast(replace(e.horascontratuais, ',', '.') as double) as horas,
                coalesce(e.indtrabintermitente = '1', false) as intermitente,
                coalesce(e.indtrabparcial = '1', false) as parcial,
                try_cast(e.idade as int) as idade_n
            from elegiveis e
            where try_cast(e.saldomovimentacao as int) = {int(adm['valor'])}
        )
        select
            b.comp,
            coalesce(m.codigo_ibge, 'ni') as mun,
            m.td as td,
            coalesce(sm2.setor, 'nao_identificado') as setor,
            case when regexp_full_match(coalesce(b.cbo2002ocupacao,''), '[0-9]{{6}}') then substr(b.cbo2002ocupacao,1,1) else 'ign' end as gg,
            case when regexp_full_match(coalesce(b.cbo2002ocupacao,''), '[0-9]{{6}}') then substr(b.cbo2002ocupacao,1,2) else 'ign' end as sp,
            {_case_codigos(norm.format(c='b.sexo'), d['sexo']['grupos'])} as sexo,
            {_case_idade('b.idade_n', d['faixa_etaria']['grupos'])} as faixa_etaria,
            {_case_codigos(norm.format(c='b.racacor'), d['raca_cor']['grupos'])} as raca_cor,
            {_case_codigos(norm.format(c='b.graudeinstrucao'), d['escolaridade']['grupos'])} as escolaridade,
            b.sal_nom,
            s.valor as sm_vigente,
            (b.sal_nom is not null and b.sal_nom > 0
             and not ({str(bool(sal['excluir_intermitente'])).lower()} and b.intermitente)
             and b.sal_nom between {sal['minimo_sm']} * s.valor and {sal['maximo_sm']} * s.valor) as sal_valido,
            (b.horas between {jor['integral_min_h']} and {jor['integral_max_h']} and not b.intermitente and not b.parcial) as integral,
            b.sal_nom * ({base} / coalesce(i.indice, {base})) as sal_real,
            i.indice is null as sem_ipca
        from base b
        left join muni m on m.cod6 = lpad(b.municipio, 6, '0')
        left join setor_map sm2 on sm2.secao = upper(b.secao)
        left join sm s on b.comp between s.inicio and s.fim
        left join ipca i on i.comp = b.comp
    """)
    desconhecidos = {}
    for dim in ("sexo", "raca_cor", "escolaridade"):
        campo = {"sexo": "sexo", "raca_cor": "racacor", "escolaridade": "graudeinstrucao"}[dim]
        r = con.execute(f"""select distinct {norm.format(c='e.'+campo)} from elegiveis e
                            where try_cast(e.saldomovimentacao as int) = 1""").fetchall()
        validos = {c for g in d[dim]['grupos'] for c in g.get('codigos', [])}
        fora = sorted(str(x[0]) for x in r if x[0] is not None and str(x[0]) not in validos)
        if fora:
            desconhecidos[dim] = fora
    info["codigos_desconhecidos"] = desconhecidos
    info["admissoes"] = con.execute("select count(*) from adm").fetchone()[0]
    info["admissoes_municipio_nao_identificado"] = con.execute("select count(*) from adm where mun='ni'").fetchone()[0]
    info["admissoes_sem_ipca"] = con.execute("select count(*) from adm where sem_ipca").fetchone()[0]
    info["salarios_validos"] = con.execute("select count(*) from adm where sal_valido").fetchone()[0]
    info["salarios_invalidos_ou_ausentes"] = info["admissoes"] - info["salarios_validos"]
    info["admissoes_jornada_integral"] = con.execute("select count(*) from adm where integral").fetchone()[0]

    # Formato longo: uma linha por admissão e dimensão, mais a linha de total.
    dims = ["sexo", "faixa_etaria", "raca_cor", "escolaridade"]
    uni = " union all ".join(
        f"select comp, mun, td, setor, gg, sp, sal_valido, integral, sal_real, '{x}' as dim, {x} as grp from adm" for x in dims)
    con.execute(f"""create or replace table longo as
        {uni} union all
        select comp, mun, td, setor, gg, sp, sal_valido, integral, sal_real, '_all', '_total' from adm""")
    return info


def _geo_union(sel: str, src: str, extra_group: str, tem_td: bool) -> str:
    """Gera as três (ou duas) abrangências: UF, território e município."""
    partes = [f"select 'uf' as nivel, '22' as geo, {sel} from {src} group by all"]
    if tem_td:
        partes.append(f"select 'td' as nivel, 'td:' || td as geo, {sel} from {src} where td is not null group by all")
    partes.append(f"select 'mun' as nivel, case when mun = 'ni' then 'ni:22' else mun end as geo, {sel} from {src} group by all")
    return " union all ".join(partes)


def cubos(con: duckdb.DuckDBPyConnection, ctx: Contexto) -> list[str]:
    lista_per, membros = periodos(ctx.competencias)
    janelas = [p for p in lista_per if p.startswith("a")]
    con.execute("create or replace table per(periodo varchar, comp int, janela boolean)")
    con.executemany("insert into per values (?, ?, ?)", [(p, c, p.startswith("a")) for p, cs in membros.items() for c in cs])
    tem_td = ctx.territorios is not None
    con.execute("""create or replace table lp as
        select l.*, p.periodo, p.janela from longo l join per p using (comp)""")
    # Recortes: total, setores (todos os períodos); grandes grupos e subgrupos CBO (só janelas)
    con.execute("""create or replace table lr as
        select *, 'tot' as rec from lp
        union all select *, 'setor:' || setor from lp
        union all select *, 'gg:' || gg from lp where janela
        union all select *, 'sp:' || sp from lp where janela""")
    sel = "periodo, rec, dim, grp, count(*) as n"
    # id determinístico (ordem das chaves): garante desempate estável na supressão
    con.execute(f"""create or replace table celulas as select row_number() over
        (order by nivel, geo, periodo, rec, dim, grp) as id, * from ({_geo_union(sel, 'lr', '', tem_td)})""")
    sel_s = ("periodo, rec, dim, grp, jornada, count(*) as ns, round(quantile_cont(sal_real, 0.5), 2) as med")
    con.execute(f"""create or replace table lrs as
        select *, 'todas' as jornada from lr where sal_valido
        union all select *, 'integral' from lr where sal_valido and integral""")
    con.execute(f"create or replace table medianas as {_geo_union(sel_s, 'lrs', '', tem_td)}")
    return janelas


def equacoes(con: duckdb.DuckDBPyConnection, tem_td: bool) -> None:
    """Relações aditivas entre células publicadas. Cada equação tem uma
    margem (is_margem) e membros que somam a margem."""
    q = []
    # E1: grupos de uma dimensão somam o total da célula
    q.append("""select 'g|'||nivel||'|'||geo||'|'||periodo||'|'||rec||'|'||dim as eq, id, false as m from celulas where dim <> '_all'
        union all select 'g|'||c.nivel||'|'||c.geo||'|'||c.periodo||'|'||c.rec||'|'||d.dim, c.id, true from celulas c
        join (select distinct dim from celulas where dim <> '_all') d on true where c.dim = '_all'""")
    # E2: municípios (inclui não identificado) somam a UF
    q.append("""select 'u|'||periodo||'|'||rec||'|'||dim||'|'||grp, id, nivel='uf' from celulas where nivel in ('uf','mun')""")
    if tem_td:
        q.append("""select 't|'||c.periodo||'|'||c.rec||'|'||c.dim||'|'||c.grp||'|'||m.td, c.id, false from celulas c
            join muni m on m.codigo_ibge = c.geo where c.nivel='mun'
            union all select 't|'||periodo||'|'||rec||'|'||dim||'|'||grp||'|'||substr(geo,4), id, true from celulas where nivel='td'""")
        q.append("""select 'v|'||periodo||'|'||rec||'|'||dim||'|'||grp, id, nivel='uf' from celulas where nivel in ('uf','td')""")
    # E5: setores somam o total
    q.append("""select 's|'||nivel||'|'||geo||'|'||periodo||'|'||dim||'|'||grp, id, rec='tot' from celulas
        where rec='tot' or rec like 'setor:%'""")
    # E6: grandes grupos CBO somam o total (janelas)
    q.append("""select 'o|'||nivel||'|'||geo||'|'||periodo||'|'||dim||'|'||grp, id, rec='tot' from celulas
        where periodo like 'a%' and (rec='tot' or rec like 'gg:%')""")
    # E7: subgrupos principais somam o grande grupo
    q.append("""select 'p|'||nivel||'|'||geo||'|'||periodo||'|'||dim||'|'||grp||'|'||
            case when rec like 'gg:%' then substr(rec,4) when rec='sp:ign' then 'ign' else substr(rec,4,1) end, id, rec like 'gg:%'
        from celulas where periodo like 'a%' and (rec like 'gg:%' or rec like 'sp:%')""")
    # E8: meses somam a janela de 12 meses
    q.append("""select 'm|'||c.nivel||'|'||c.geo||'|'||c.rec||'|'||c.dim||'|'||c.grp||'|'||p.periodo, c.id, false
        from celulas c join per p on c.periodo = 'm'||p.comp and p.janela
        union all select 'm|'||nivel||'|'||geo||'|'||rec||'|'||dim||'|'||grp||'|'||periodo, id, true
        from celulas where periodo like 'a%' and (rec='tot' or rec like 'setor:%')""")
    con.execute("create or replace table eq as " + " union all ".join(f"select * from ({x})" for x in q))
    con.execute("alter table eq rename column m to margem")


def sigilo(con: duckdb.DuckDBPyConnection, minimo: int, max_iter: int = 50) -> dict:
    con.execute(f"alter table celulas add column if not exists s boolean")
    # Grupos "ignorado" (informação não preenchida pelo empregador) não revelam
    # atributo de pessoa e ficam fora da supressão primária; continuam podendo
    # ser suprimidos como complementares.
    con.execute(f"update celulas set s = n < {minimo} and grp <> 'ignorado'")
    primarias = con.execute("select count(*) from celulas where s").fetchone()[0]
    it = 0
    for it in range(1, max_iter + 1):
        con.execute("""create or replace temp table cand as
            with st as (select e.eq, c.id, c.n, c.s, e.margem from eq e join celulas c using (id)),
                 um as (select eq from st group by eq having sum(case when s then 1 else 0 end) = 1),
                 c2 as (select st.eq, st.id, row_number() over (partition by st.eq order by st.margem, st.n, st.id) rn
                        from st join um using (eq) where not st.s)
            select distinct id from c2 where rn = 1""")
        n = con.execute("select count(*) from cand").fetchone()[0]
        if n == 0:
            break
        con.execute("update celulas set s = true where id in (select id from cand)")
    secundarias = con.execute("select count(*) from celulas where s").fetchone()[0] - primarias
    pendentes = con.execute("""with st as (select e.eq, c.s from eq e join celulas c using (id))
        select count(*) from (select eq from st group by eq having sum(case when s then 1 else 0 end) = 1)""").fetchone()[0]
    return {"celulas": con.execute("select count(*) from celulas").fetchone()[0],
            "supressoes_primarias": primarias, "supressoes_secundarias": secundarias,
            "iteracoes": it, "equacoes_com_uma_supressao": pendentes}


def sigilo_medianas(con: duckdb.DuckDBPyConnection, minimo_mediana: int) -> None:
    con.execute(f"""create or replace table medianas_pub as
        select m.* from medianas m
        join celulas c on c.nivel = m.nivel and c.geo = m.geo and c.periodo = m.periodo
            and c.rec = m.rec and c.dim = m.dim and c.grp = m.grp
        where not c.s and m.ns >= {minimo_mediana}""")
