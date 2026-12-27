#!/usr/bin/env bash
# WHAT CHROMIUM NEEDS FROM THE SYSTEM, WITHOUT WAITING FOR A SLOW MIRROR
# (2026-12-27). The runner image has every library and the common fonts. What
# it lacks is a set of fonts for signs and scripts the page's own fonts do not
# have. Chromium starts without them, but it would draw and measure those
# characters differently, so they stay.
#
# Playwright's own `install-deps` also asks for a new package list (7 MB) and
# upgrades libraries that are there already, every time, from one mirror. When
# Azure's crawled (about 100 kB/s) three tries of 90 s failed the job.
#
# Here: only what is missing, kept between runs ($1, a cached folder), so most
# runs download nothing. apt takes a kept file only when its version and size are
# the ones in Ubuntu's list, and downloads it otherwise. A slow or failed
# download goes on from where it stopped, at another mirror. When all three
# fail, the job fails: the tests do not run with other fonts.
set -uo pipefail

kept=${1:?the folder that is kept between runs}
mkdir -p "$kept"
mirrors=(
  ""                                      # the image's own, the nearest
  "http://archive.ubuntu.com/ubuntu/"
  "http://mirrors.edge.kernel.org/ubuntu/"
)
limit=${SYSTEM_PACKAGES_LIMIT_S:-60}

# The packages Playwright names for this browser that are not installed.
missing() {
  local said name
  # it exits 1 when something is missing, so its words are read, not its code
  said=$(node node_modules/@playwright/test/cli.js install-deps --dry-run chromium 2>&1)
  case "$said" in
    *"All system dependencies are installed."*) return 0 ;;
    *"Missing system dependencies ("*) ;;
    *) echo "$said" >&2; return 1 ;;
  esac
  for name in $(sed -n 's/^  \([a-z0-9][a-z0-9+.:-]*\)$/\1/p' <<<"$said"); do
    # an installed one is only named because a newer version exists
    [ "$(dpkg-query -W -f='${db:Status-Status}' "$name" 2>/dev/null)" = installed ] \
      || echo "$name"
  done
}

apt() { # <seconds> <apt-get arguments...>
  local seconds=$1; shift
  sudo timeout --kill-after=10 "$seconds" apt-get -y --no-install-recommends \
    -o Dir::Cache::archives="$kept" -o APT::Keep-Downloaded-Packages=true \
    -o Acquire::Retries=0 -o Acquire::http::Timeout=15 "$@"
}

fresh=no   # whether the image's package list has to be renewed
for mirror in "${mirrors[@]}"; do
  if [ -n "$mirror" ]; then
    echo "::warning::browser system packages: now from $mirror"
    echo "$mirror" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
  fi
  if [ $fresh = yes ]; then apt "$limit" update || continue; fi
  if ! need=$(missing); then fresh=yes; continue; fi
  if [ -n "$need" ]; then
    # shellcheck disable=SC2086  # one word per package
    apt "$limit" install --download-only $need
    code=$?
    if [ $code -ne 0 ]; then
      # 124 and 137: too slow. Anything else: the list may be out of date
      case $code in 124|137) ;; *) fresh=yes ;; esac
      continue
    fi
    # shellcheck disable=SC2086
    apt 120 install --no-download $need || exit 1
  fi
  # the cache is saved by the runner's own user
  sudo rm -rf "$kept/partial" "$kept/lock"
  sudo chown -R "$(id -u)" "$kept"
  echo "browser system packages: added ${need:-nothing}" | tr '\n' ' '; echo
  exit 0
done
echo "::error::browser system packages: no mirror answered in time"
exit 1
