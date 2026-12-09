"""IPCA (SIDRA, tabela 1737, variável 2266 — número-índice, dez/1993 = 100).

Fórmula de correção do salário de admissão da competência m para o mês-base b:
    salario_real = salario_nominal * (I_b / I_m)
onde I é o número-índice do IPCA. O mês-base é o último mês com IPCA
publicado que seja maior ou igual à competência mais recente do Caged; se o
IPCA desse mês ainda não saiu, usa-se o último índice disponível e isso é
registrado no manifesto.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from .config import fontes


def _parse(bruto: bytes) -> dict[int, float]:
    dados = json.loads(bruto)
    if not isinstance(dados, list) or len(dados) < 2:
        raise RuntimeError("resposta SIDRA vazia ou inesperada")
    cab = dados[0]
    chave_mes = next((k[:-1] + "C" for k, v in cab.items() if k.endswith("N") and v.strip().lower() in ("mês", "mes")), None)
    if chave_mes is None:
        raise RuntimeError(f"dimensão 'Mês' não encontrada no cabeçalho SIDRA: {cab}")
    serie = {}
    for linha in dados[1:]:
        v = linha.get("V", "").strip()
        if v in ("", "...", "-", "X"):
            continue
        serie[int(linha[chave_mes])] = float(v.replace(",", "."))
    return serie


def coletar(local: Path | None = None) -> dict:
    cfg = fontes()["sidra_ipca"]
    if local is not None:
        bruto = local.read_bytes()
    else:
        from .rede import baixar_http
        bruto = baixar_http(cfg["url"], cache_nome="sidra_ipca_1737_2266")
    serie = _parse(bruto)
    meses = sorted(serie)
    regras = [
        ("série não vazia", len(serie) > 0, f"{len(serie)} meses"),
        ("valores positivos", all(v > 0 for v in serie.values()), ""),
        ("sem lacunas mensais desde 2019", _sem_lacunas([m for m in meses if m >= 201901]), ""),
    ]
    ok = all(r[1] for r in regras)
    return {
        "status": "ok" if ok else "falhou",
        "fonte": "IBGE — SIDRA, tabela 1737 (IPCA), variável 2266 (número-índice, dez/1993=100)",
        "url": cfg["url"], "metodo": cfg["metodo"], "unidade": cfg["unidade"],
        "data_coleta": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "linhas": len(serie), "ultimo_mes": meses[-1] if meses else None,
        "serie": {str(k): serie[k] for k in meses if k >= 201901},
        "formula": "salario_real = salario_nominal × (IPCA[mês-base] / IPCA[competência])",
        "validacao": {"ok": ok, "regras": [{"regra": r, "ok": o, "detalhe": d} for r, o, d in regras]},
    }


def _sem_lacunas(meses: list[int]) -> bool:
    for a, b in zip(meses, meses[1:]):
        ya, ma = divmod(a, 100)
        esperado = a + 1 if ma < 12 else (ya + 1) * 100 + 1
        if b != esperado:
            return False
    return True


def escolher_mes_base(serie: dict[str, float], competencia_mais_recente: int) -> int:
    meses = sorted(int(k) for k in serie)
    elegiveis = [m for m in meses if m >= competencia_mais_recente]
    return elegiveis[0] if elegiveis else meses[-1]
