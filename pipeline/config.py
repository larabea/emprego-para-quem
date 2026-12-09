"""Caminhos e leitura de configuração versionada."""
from __future__ import annotations

import csv
import json
import os
from dataclasses import dataclass
from pathlib import Path

import yaml

RAIZ = Path(__file__).resolve().parent.parent
CONFIG = RAIZ / "config"
DADOS_PUBLICOS = Path(os.environ.get("EPQ_DADOS_PUBLICOS", RAIZ / "public" / "data"))
CACHE = Path(os.environ.get("EPQ_CACHE", RAIZ / "data" / "cache"))
STAGING = Path(os.environ.get("EPQ_STAGING", RAIZ / "data" / "staging"))
REF = Path(os.environ.get("EPQ_REF", RAIZ / "data" / "ref"))


def carregar_yaml(nome: str) -> dict:
    with open(CONFIG / nome, encoding="utf-8") as f:
        return yaml.safe_load(f)


def fontes() -> dict:
    return carregar_yaml("fontes.yaml")


def categorias() -> dict:
    return carregar_yaml("categorias.yaml")


@dataclass(frozen=True)
class SalarioMinimo:
    inicio: int  # AAAAMM
    valor: float
    ato: str


def salario_minimo() -> list[SalarioMinimo]:
    with open(CONFIG / "salario_minimo.csv", encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    out = [
        SalarioMinimo(int(r["vigencia_inicio"].replace("-", "")), float(r["valor_reais"]), r["ato_legal"])
        for r in linhas
    ]
    return sorted(out, key=lambda s: s.inicio)


def escrever_json(caminho: Path, obj) -> None:
    """Escrita determinística: chaves ordenadas, sem espaços supérfluos."""
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_suffix(caminho.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        f.write("\n")
    os.replace(tmp, caminho)


def ler_json(caminho: Path, padrao=None):
    if not caminho.exists():
        return padrao
    with open(caminho, encoding="utf-8") as f:
        return json.load(f)
