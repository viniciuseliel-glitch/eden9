#!/usr/bin/env bash
# Instala/atualiza o servidor do ÉDEN-9 no minipc (Debian). Preserva /opt/eden9/dados.
# Uso: bash servidor/instalar-minipc.sh   (opcionais: MINIPC, MINIPC_KEY)
set -euo pipefail
HOST="${MINIPC:-root@192.168.100.35}"
KEY="${MINIPC_KEY:-$HOME/.ssh/id_ed25519_orangepi}"
SSH="ssh -i $KEY -o BatchMode=yes $HOST"
cd "$(dirname "$0")/.."
echo "→ copiando para $HOST:/opt/eden9"
$SSH 'mkdir -p /opt/eden9/servidor /opt/eden9/js/sim /opt/eden9/dados'
# a simulação é a mesma do navegador
tar -cf - servidor/server.js servidor/rede.js servidor/planetas.js servidor/package.json servidor/teste.mjs servidor/eden9.service \
  js/data.js js/noise.js js/world.js js/sim | $SSH 'tar -xf - -C /opt/eden9'
echo "→ dependências"
$SSH 'cd /opt/eden9/servidor && (npm install --omit=dev --no-audit --no-fund --loglevel=error || { echo "npm falhou; copiando node_modules do nucleo-ar"; cp -r /opt/nucleo-ar/node_modules /opt/eden9/servidor/; })'
echo "→ testes"
$SSH 'cd /opt/eden9/servidor && node teste.mjs | tail -1'
echo "→ serviço"
$SSH 'cp /opt/eden9/servidor/eden9.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable eden9 >/dev/null 2>&1; systemctl restart eden9; sleep 4; systemctl is-active eden9; journalctl -u eden9 -n 6 --no-pager -o cat'
