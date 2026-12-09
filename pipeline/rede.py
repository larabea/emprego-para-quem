"""Acesso à rede com tentativas limitadas, espera progressiva e cache.

Nenhuma fonte usada exige chave. Mesmo assim, URLs e cabeçalhos são
registrados sem parâmetros sensíveis, e nada aqui lê variáveis de segredo.
"""
from __future__ import annotations

import ftplib
import hashlib
import json
import logging
import time
from pathlib import Path

import requests

from .config import CACHE, fontes

log = logging.getLogger("rede")


class FonteIndisponivel(RuntimeError):
    """A fonte não respondeu após todas as tentativas."""


def _politica():
    r = fontes()["rede"]
    return int(r["tentativas"]), float(r["espera_inicial_s"]), float(r["espera_maxima_s"]), float(r["timeout_s"]), r["user_agent"]


def _esperar(tentativa: int, inicial: float, maxima: float) -> None:
    espera = min(maxima, inicial * (2 ** (tentativa - 1)))
    log.info("aguardando %.0fs antes da próxima tentativa", espera)
    time.sleep(espera)


def baixar_http(url: str, params: dict | None = None, *, cache_nome: str | None = None) -> bytes:
    """GET com tentativas. Usa ETag/Last-Modified do cache quando existir."""
    tentativas, inicial, maxima, timeout, ua = _politica()
    chave = cache_nome or hashlib.sha256((url + json.dumps(params or {}, sort_keys=True)).encode()).hexdigest()[:16]
    corpo_cache = CACHE / "http" / f"{chave}.bin"
    meta_cache = CACHE / "http" / f"{chave}.json"
    cabecalhos = {"User-Agent": ua, "Accept": "application/json, */*"}
    if corpo_cache.exists() and meta_cache.exists():
        meta = json.loads(meta_cache.read_text())
        if meta.get("etag"):
            cabecalhos["If-None-Match"] = meta["etag"]
        if meta.get("last_modified"):
            cabecalhos["If-Modified-Since"] = meta["last_modified"]
    ultimo_erro: Exception | None = None
    for t in range(1, tentativas + 1):
        try:
            resp = requests.get(url, params=params, headers=cabecalhos, timeout=timeout)
            if resp.status_code == 304 and corpo_cache.exists():
                log.info("cache válido (304) para %s", url)
                return corpo_cache.read_bytes()
            if resp.status_code == 429 or resp.status_code >= 500:
                raise requests.HTTPError(f"HTTP {resp.status_code}")
            resp.raise_for_status()
            corpo_cache.parent.mkdir(parents=True, exist_ok=True)
            corpo_cache.write_bytes(resp.content)
            meta_cache.write_text(json.dumps({
                "url": url, "etag": resp.headers.get("ETag"),
                "last_modified": resp.headers.get("Last-Modified"),
            }))
            return resp.content
        except (requests.RequestException, OSError) as e:  # noqa: PERF203
            ultimo_erro = e
            log.warning("tentativa %d/%d falhou para %s: %s", t, tentativas, url, e)
            if t < tentativas:
                _esperar(t, inicial, maxima)
    raise FonteIndisponivel(f"{url}: {ultimo_erro}")


class FTPCaged:
    """Cliente FTP anônimo com reconexão e tentativas limitadas."""

    def __init__(self, host: str, raiz: str):
        self.host, self.raiz = host, raiz
        self.tentativas, self.inicial, self.maxima, self.timeout, _ = _politica()
        self._ftp: ftplib.FTP | None = None

    def _conectar(self) -> ftplib.FTP:
        if self._ftp is None:
            ftp = ftplib.FTP(self.host, timeout=self.timeout)
            ftp.login()
            ftp.set_pasv(True)
            ftp.encoding = "latin-1"
            self._ftp = ftp
        return self._ftp

    def _fechar(self) -> None:
        if self._ftp is not None:
            try:
                self._ftp.quit()
            except Exception:  # noqa: BLE001
                pass
            self._ftp = None

    def _com_tentativas(self, func):
        ultimo: Exception | None = None
        for t in range(1, self.tentativas + 1):
            try:
                return func(self._conectar())
            except (ftplib.all_errors) as e:
                ultimo = e
                log.warning("FTP tentativa %d/%d: %s", t, self.tentativas, e)
                self._fechar()
                if t < self.tentativas:
                    _esperar(t, self.inicial, self.maxima)
        raise FonteIndisponivel(f"ftp://{self.host}: {ultimo}")

    def listar(self, subdir: str = "") -> list[str]:
        caminho = f"{self.raiz}/{subdir}".rstrip("/")
        return self._com_tentativas(lambda f: sorted(n.rsplit("/", 1)[-1] for n in f.nlst(caminho)))

    def tamanho(self, caminho_rel: str) -> int | None:
        def _t(f):
            f.voidcmd("TYPE I")
            return f.size(f"{self.raiz}/{caminho_rel}")
        try:
            return self._com_tentativas(_t)
        except FonteIndisponivel:
            return None

    def baixar(self, caminho_rel: str, destino: Path) -> Path:
        destino.parent.mkdir(parents=True, exist_ok=True)
        tmp = destino.with_suffix(destino.suffix + ".parcial")

        def _b(f):
            with open(tmp, "wb") as out:
                f.retrbinary(f"RETR {self.raiz}/{caminho_rel}", out.write, blocksize=1 << 20)
            tmp.replace(destino)
            return destino
        r = self._com_tentativas(_b)
        time.sleep(1)  # respeito ao servidor entre arquivos
        return r

    def fechar(self) -> None:
        self._fechar()
