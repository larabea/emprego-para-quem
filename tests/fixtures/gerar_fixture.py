"""Gera um conjunto de dados 100% SINTÉTICO, só para testes automatizados.

Nada aqui representa o Piauí real: os 224 "municípios" são quadrados numa
grade, com nomes "Município Fictício NNN" e códigos 2290010..2292240; os
microdados seguem o layout de colunas do Novo Caged, mas os valores são
sorteados com semente fixa. O lote resultante é marcado como sintético no
manifesto e o site exibe uma faixa de aviso.

Uso: python tests/fixtures/gerar_fixture.py <pasta_destino> [--codigo-invalido]
"""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

CABECALHO = ("competênciamov;região;uf;município;seção;subclasse;saldomovimentação;cbo2002ocupação;categoria;"
             "graudeinstrução;idade;horascontratuais;raçacor;sexo;tipoempregador;tipoestabelecimento;"
             "tipomovimentação;tipodedeficiência;indtrabintermitente;indtrabparcial;salário;tamestabjan;"
             "indicadoraprendiz;origemdainformação;competênciadec;indicadordeforadoprazo;unidadesaláriocódigo;"
             "valorsaláriofixo")
SECOES = list("ABCDEFGHIJKLMNOPQRSTU")
CBOS = ["411005", "421125", "513205", "514320", "521110", "622020", "715210", "717020", "782510", "784205",
        "322205", "223505", "231205", "252105", "354125", "141205", "911305", "848305", "763210", "517330"]


def municipios():
    return [{"id": 2290000 + i * 10, "nome": f"Município Fictício {i:03d}"} for i in range(1, 225)]


def malha(muns):
    feats = []
    lon0, lat0, passo = -45.8, -10.6, 0.42
    for k, m in enumerate(muns):
        c, r = k % 16, k // 16
        x, y = lon0 + c * passo, lat0 + r * passo
        feats.append({"type": "Feature", "properties": {"codarea": str(m["id"])},
                      "geometry": {"type": "Polygon", "coordinates": [[[x, y], [x + passo, y], [x + passo, y + passo],
                                                                        [x, y + passo], [x, y]]]}})
    return {"type": "FeatureCollection", "features": feats}


def ipca(meses):
    linhas = [{"NC": "Nível Territorial (Código)", "D1N": "Brasil", "D2N": "Variável", "D3N": "Mês", "D3C": "Mês (Código)", "V": "Valor"}]
    v = 7000.0
    for m in meses:
        v *= 1.004
        linhas.append({"D3C": str(m), "V": f"{v:.2f}"})
    return linhas


def gerar(destino: Path, codigo_invalido: bool = False) -> None:
    rnd = random.Random(20261208)
    destino.mkdir(parents=True, exist_ok=True)
    muns = municipios()
    (destino / "localidades.json").write_text(json.dumps(muns, ensure_ascii=False), encoding="utf-8")
    (destino / "malha.geojson").write_text(json.dumps(malha(muns)), encoding="utf-8")
    (destino / "cnae_secoes.json").write_text(json.dumps(
        [{"id": s, "descricao": f"SEÇÃO {s} (FICTÍCIA)"} for s in SECOES], ensure_ascii=False), encoding="utf-8")
    meses = [y * 100 + m for y in (2024, 2025, 2026) for m in range(1, 13)]
    meses = [m for m in meses if 202411 <= m <= 202610]
    (destino / "ipca.json").write_text(json.dumps(ipca([m for m in range(201901, 202700) if 1 <= m % 100 <= 12])), encoding="utf-8")
    pesos = [rnd.paretovariate(1.2) for _ in muns]
    pesos[0] *= 40  # um polo concentra admissões, como capitais costumam concentrar
    caged = destino / "caged"

    def linha(comp, saldo, dec=None, fora=0):
        mun = rnd.choices(muns, pesos)[0]["id"]
        cbo = rnd.choice(CBOS)
        sexo = rnd.choices(["1", "3", "9"], [55, 44, 1])[0]
        if codigo_invalido and rnd.random() < 0.01:
            sexo = "7"
        raca = rnd.choices(["1", "2", "3", "4", "5", "6", "9"], [20, 9, 55, 1, 1, 12, 2])[0]
        esc = rnd.choices(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "80", "99"],
                          [1, 2, 2, 5, 8, 7, 50, 6, 15, 1, 1, 1, 1])[0]
        idade = rnd.choice([str(rnd.randint(16, 70)), str(rnd.randint(18, 35))])
        inter = "1" if rnd.random() < 0.03 else "0"
        parc = "1" if rnd.random() < 0.05 else "0"
        horas = "44" if rnd.random() < 0.8 else rnd.choice(["20", "30", "36", "40"])
        base = 1621 * (1.0 + (0.6 if cbo[0] in "123" else 0.1) + rnd.random() * 0.8)
        sal = "0,00" if inter == "1" and rnd.random() < 0.5 else f"{base:.2f}".replace(".", ",")
        if rnd.random() < 0.01:
            sal = ""
        sec = rnd.choice(SECOES[:19])
        return ";".join([str(comp), "2", "22", str(mun)[:6], sec, "4711302", saldo, cbo, "101", esc, idade, horas,
                         raca, sexo, "0", "1", "10" if saldo == "1" else "31", "0", inter, parc, sal, "5", "0", "1",
                         str(dec or comp), str(fora), "5", sal])

    for comp in meses:
        pasta = caged / str(comp)[:4] / str(comp)
        pasta.mkdir(parents=True, exist_ok=True)
        n = 900 + rnd.randint(0, 200) + (300 if comp % 100 in (3, 4) else 0)
        linhas = [linha(comp, "1") for _ in range(n)] + [linha(comp, "-1") for _ in range(int(n * 0.8))]
        (pasta / f"CAGEDMOV{comp}.txt").write_text(CABECALHO + "\n" + "\n".join(linhas) + "\n", encoding="utf-8")
        # declarações fora do prazo do mês anterior, entregues nesta pasta
        ant = meses[meses.index(comp) - 1] if meses.index(comp) > 0 else None
        if ant:
            fl = [linha(ant, "1", comp, 1) for _ in range(25)]
            (pasta / f"CAGEDFOR{comp}.txt").write_text(CABECALHO + "\n" + "\n".join(fl) + "\n", encoding="utf-8")
            # exclusões: repetem exatamente 5 registros do mês anterior + 1 sem par
            mov_ant = (caged / str(ant)[:4] / str(ant) / f"CAGEDMOV{ant}.txt").read_text(encoding="utf-8").splitlines()[1:6]
            exc = mov_ant + [linha(ant, "1")]
            (pasta / f"CAGEDEXC{comp}.txt").write_text(CABECALHO + ";indicadordeexclusão\n" +
                                                       "\n".join(x + ";1" for x in exc) + "\n", encoding="utf-8")
    # um mês comprimido em .7z, para exercitar a extração
    try:
        import py7zr
        alvo = caged / "2026" / "202610" / "CAGEDMOV202610.txt"
        with py7zr.SevenZipFile(alvo.with_suffix(".7z"), "w") as z:
            z.write(alvo, alvo.name)
        alvo.unlink()
    except ImportError:
        pass


if __name__ == "__main__":
    gerar(Path(sys.argv[1]), "--codigo-invalido" in sys.argv)
    print("fixture sintética gerada em", sys.argv[1])
