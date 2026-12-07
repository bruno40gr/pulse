#!/bin/bash
# Print the identity of this checkout, and optionally verify a commit someone cited.
#
#   bash scripts/session-check.sh            # who am I?
#   bash scripts/session-check.sh 401e4ac    # does this commit exist, and is it on origin?
#
# Two sessions of the same model in different checkouts will disagree about what exists.
# This prints the facts that settle it, so nobody has to argue about who is right.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

# Answer for the repository, not for this clone: a stale remote-tracking ref has caused
# a false "this commit does not exist" report before.
git fetch --quiet origin 2>/dev/null || echo "note         could not fetch; remote state may be stale"
echo "checkout     $(pwd)"
echo "branch       $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '(detached)')"
echo "head         $(git rev-parse --short HEAD 2>/dev/null || echo '?')"
read -r ahead behind <<<"$(git rev-list --left-right --count HEAD...@{u} 2>/dev/null || echo '? ?')"
echo "vs upstream  ${ahead} ahead, ${behind} behind"
echo -n "docker       "; docker info >/dev/null 2>&1 && echo present || echo absent
echo -n ".env.local   "; [ -f .env.local ] && echo present || echo absent
echo -n "suite        "; node --test scripts/security/*.test.cjs 2>&1 | grep -m1 -E '^ℹ tests' || echo 'not run'

if [ $# -ge 1 ]; then
  echo
  for sha in "$@"; do
    if ! git cat-file -e "${sha}^{commit}" 2>/dev/null; then
      echo "$sha  NOT IN THIS CHECKOUT - the work does not exist here, whatever a ticket says"
    elif [ -n "$(git branch -r --contains "$sha" 2>/dev/null)" ]; then
      echo "$sha  exists and is on origin: $(git log -1 --format='%s' "$sha")"
    else
      echo "$sha  exists locally but is NOT on origin - unpublished, so nobody else can see it"
    fi
  done
fi
