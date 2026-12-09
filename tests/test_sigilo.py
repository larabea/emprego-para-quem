"""Teste unitário da supressão complementar em um caso pequeno feito à mão."""
import duckdb

from pipeline.agregar import sigilo


def test_supressao_complementar_protege_por_diferenca():
    con = duckdb.connect()
    # Uma célula: total 100 = A 60 + B 35 + C 5 (C é pequena)
    con.execute("create table celulas(id int, grp varchar, n int)")
    con.execute("insert into celulas values (1,'_total',100),(2,'a',60),(3,'b',35),(4,'c',5)")
    con.execute("create table eq(eq varchar, id int, margem boolean)")
    con.execute("insert into eq values ('e',1,true),('e',2,false),('e',3,false),('e',4,false)")
    r = sigilo(con, 10)
    s = dict(con.execute("select grp, s from celulas").fetchall())
    assert s == {"_total": False, "a": False, "b": True, "c": True}
    assert r["equacoes_com_uma_supressao"] == 0


def test_ignorado_fica_fora_da_supressao_primaria():
    con = duckdb.connect()
    con.execute("create table celulas(id int, grp varchar, n int)")
    con.execute("insert into celulas values (1,'_total',100),(2,'mulher',45),(3,'homem',52),(4,'ignorado',3)")
    con.execute("create table eq(eq varchar, id int, margem boolean)")
    con.execute("insert into eq values ('e',1,true),('e',2,false),('e',3,false),('e',4,false)")
    sigilo(con, 10)
    assert con.execute("select count(*) from celulas where s").fetchone()[0] == 0
