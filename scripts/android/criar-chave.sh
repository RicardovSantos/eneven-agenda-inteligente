#!/usr/bin/env bash
# Cria a chave de upload do app Android e cadastra os 3 segredos no GitHub.
# Rode NO SEU COMPUTADOR (não aqui no chat). Pede as senhas no terminal; elas não aparecem na tela,
# não vão para o Git e não passam por mim. Requer: JDK 17 (keytool), gh (GitHub CLI logado) e base64.
set -euo pipefail

REPO="${REPO:-RicardovSantos/eneven-agenda-inteligente}"
PASTA="${PASTA:-$HOME/eneven-android-chave}"
ALIAS="eneven-agenda"

command -v keytool >/dev/null || { echo "Falta o JDK 17 (keytool)."; exit 1; }
command -v gh >/dev/null || { echo "Falta o GitHub CLI (gh). Rode: gh auth login"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Faça login: gh auth login"; exit 1; }

mkdir -p "$PASTA"
chmod 700 "$PASTA"
KS="$PASTA/android.keystore"
[ -e "$KS" ] && { echo "Já existe $KS. Não vou sobrescrever. Apague de propósito se for recriar."; exit 1; }

echo "Escolha uma senha FORTE (sem aspas, \$, crase ou barra invertida; mínimo 8 caracteres)."
read -rsp "Senha da chave: " SENHA; echo
read -rsp "Repita a senha: " SENHA2; echo
[ "$SENHA" = "$SENHA2" ] || { echo "As senhas não conferem."; exit 1; }
case "$SENHA" in *[\"\'\$\`\\]*) echo "A senha tem caractere proibido (aspas, \$, crase ou barra)."; exit 1;; esac
[ "${#SENHA}" -ge 8 ] || { echo "Senha curta demais."; exit 1; }

keytool -genkeypair -v -keystore "$KS" -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$SENHA" -keypass "$SENHA" -dname "CN=Eneven Tech, O=Eneven Tech, C=BR"

# Sem quebras de linha, como o workflow espera.
base64 < "$KS" | tr -d '\n' | gh secret set ANDROID_UPLOAD_KEYSTORE_BASE64 --repo "$REPO"
printf '%s' "$SENHA" | gh secret set BUBBLEWRAP_KEYSTORE_PASSWORD --repo "$REPO"
printf '%s' "$SENHA" | gh secret set BUBBLEWRAP_KEY_PASSWORD --repo "$REPO"

echo
echo "Impressão digital SHA-256 da chave de upload (guarde; vai para ANDROID_APP_SHA256_FINGERPRINTS):"
keytool -list -v -keystore "$KS" -alias "$ALIAS" -storepass "$SENHA" | grep "SHA256:" | sed 's/.*SHA256: //'
echo
chmod 600 "$KS"
echo "FEITO. Agora FAÇA BACKUP de $KS e da senha em 2 lugares seguros (ex.: gerenciador de senhas e pendrive)."
echo "Sem esse arquivo e a senha você NÃO consegue mais atualizar o app na Play."
