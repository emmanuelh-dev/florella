"""Recibe los webhooks de Mimir y deja pendiente la publicacion del sitio.

Lo despierta florella-avisos.socket cuando llega un aviso y termina solo. No
publica nada: deja el archivo que vigila florella-publicador.path.
"""
import hashlib
import hmac
import os
import socket
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

LIMITE = 64 * 1024
INACTIVO = 15


def firma_valida(cuerpo, firma, claves):
    """Cada negocio tiene su webhook y su clave: basta con que una coincida."""
    esperadas = ["sha256=" + hmac.new(c.encode(), cuerpo, hashlib.sha256).hexdigest() for c in claves]
    return any([hmac.compare_digest(e.encode(), firma.encode()) for e in esperadas])


class Receptor(BaseHTTPRequestHandler):
    timeout = 10

    def do_POST(self):
        try:
            largo = int(self.headers.get("Content-Length", ""))
        except ValueError:
            largo = -1
        if not 0 <= largo <= LIMITE:
            return self.responder(413)
        if not firma_valida(self.rfile.read(largo), self.headers.get("X-Bx-Signature", ""), self.server.claves):
            return self.responder(401)
        self.server.pendiente.touch()
        print("Aviso recibido: se publicará cuando pasen 5 minutos sin cambios.", flush=True)
        self.responder(204)

    def responder(self, estado):
        self.send_response(estado)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def address_string(self):
        return "nginx"

    def log_request(self, code="-", size="-"):
        if str(code) != "204":
            print(f"Rechazado: HTTP {code}", flush=True)


class Servidor(HTTPServer):
    """Atiende el socket que entrega systemd y sale tras un rato sin avisos."""

    address_family = socket.AF_UNIX
    timeout = INACTIVO
    activo = True

    def __init__(self, sock, claves, pendiente):
        super().__init__(("", 0), Receptor, bind_and_activate=False)
        self.socket.close()
        self.socket, self.claves, self.pendiente = sock, claves, Path(pendiente)

    def handle_timeout(self):
        self.activo = False


if __name__ == "__main__":
    claves = Path(os.environ["CREDENTIALS_DIRECTORY"], "claves").read_text().split()
    if not claves:
        sys.exit("No hay claves de webhook configuradas")
    servidor = Servidor(socket.socket(fileno=3), claves, Path(os.environ["STATE_DIRECTORY"], "pendiente"))
    while servidor.activo:
        servidor.handle_request()
