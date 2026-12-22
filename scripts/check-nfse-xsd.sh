#!/usr/bin/env bash
# Avisa (via issue) quando o portal da NFS-e publica um arquivo de esquemas XSD novo, como o da
# NT 009 release 4 (grupos do Simples Nacional na DPS). Compara os .zip listados nas páginas de
# documentação técnica com docs/fiscal/nfse-xsd-known.txt.
# Uso: scripts/check-nfse-xsd.sh [--dry-run] [--update]
#   --dry-run  só imprime; --update  regrava a lista conhecida (depois de tratar os novos).
# Precisa de: bash, curl, gh (autenticado, fora do --dry-run/--update).
set -euo pipefail

dry_run=false; update=false
for arg in "$@"; do
  case "$arg" in --dry-run) dry_run=true ;; --update) update=true ;; *) echo "argumento desconhecido: $arg" >&2; exit 2 ;; esac
done

cd "$(dirname "$0")/.."
known_file="docs/fiscal/nfse-xsd-known.txt"
pages=(
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc"
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual"
)

found="$(mktemp)"; trap 'rm -f "$found"' EXIT
for page in "${pages[@]}"; do
  html="$(curl -fsSL -m 60 --retry 3 "$page")" || { echo "Não consegui ler $page" >&2; exit 1; }
  # Os links vêm no HTML e no JSON da página (com / escapado como \u002F).
  printf '%s' "$html" | sed 's#\\u002F#/#g' \
    | grep -oE '/nfse/pt-br/[A-Za-z0-9_./-]*documentacao-tecnica/[A-Za-z0-9_./-]+\.zip' >>"$found" || true
done
sort -u -o "$found" "$found"
[ -s "$found" ] || { echo "Nenhum .zip encontrado: a página mudou de formato? Confira o script." >&2; exit 1; }

if $update; then
  cp "$found" "$known_file"; echo "Lista atualizada: $(wc -l <"$known_file") arquivo(s)."; exit 0
fi
[ -f "$known_file" ] || { echo "Falta $known_file (rode com --update uma vez)" >&2; exit 1; }

new="$(comm -13 "$known_file" "$found")"
if [ -z "$new" ]; then echo "Nenhum XSD novo da NFS-e."; exit 0; fi

title="NFS-e: novo arquivo de esquemas XSD publicado"
body="$(cat <<MD
O portal da NFS-e publicou arquivo(s) de esquemas que ainda não conhecemos:

$(printf '%s\n' "$new" | sed 's#^#- https://www.gov.br#')

O que fazer:
1. Baixe e compare com \`vendor/open-nfse/schemas\` (procure \`regApIBSCBSSN\`, \`cAtivSN\`, \`gTribSN\`, \`vReceitaBrutaSN\` para a NT 009 release 4).
2. Atualize os esquemas e o montador da DPS; veja \`docs/fiscal/nt-009-prontidao.md\`.
3. Depois, rode \`scripts/check-nfse-xsd.sh --update\` e faça commit da lista.
MD
)"
if $dry_run; then printf '%s\n\n%s\n' "$title" "$body"; exit 0; fi
open="$(gh api -X GET search/issues -f q="repo:${GITHUB_REPOSITORY:?} is:issue is:open in:title \"$title\"" --jq '.total_count')"
if [ "$open" != "0" ]; then echo "Já existe issue aberta: $title"; exit 0; fi
gh api "repos/$GITHUB_REPOSITORY/issues" -f title="$title" -f body="$body" --jq '.html_url'
