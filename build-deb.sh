#!/bin/sh
# Builds dist/ox-bbb_<version>_all.deb. Usage: [MAINTAINER="Name <mail>"] ./build-deb.sh [version]
set -eu
cd "$(dirname "$0")"
VERSION="${1:-0.5.0}"
MAINTAINER="${MAINTAINER:-ox-bbb maintainers <noreply@example.org>}"
ROOT="$(mktemp -d)"; chmod 755 "$ROOT"
trap 'rm -rf "$ROOT"' EXIT

install -D -m 644 ox-plugin/apps/ox-bbb/register.js        "$ROOT/opt/open-xchange/appsuite/apps/ox-bbb/register.js"
install -D -m 644 ox-plugin/manifests/ox-bbb.json          "$ROOT/opt/open-xchange/appsuite/manifests/ox-bbb.json"
install -D -m 644 ox-plugin/etc/ox-bbb.properties          "$ROOT/opt/open-xchange/etc/ox-bbb.properties"
install -D -m 755 join-service/bbb_join.py                 "$ROOT/opt/ox-bbb/bbb_join.py"
for f in join-service/static/*; do install -D -m 644 "$f" "$ROOT/opt/ox-bbb/static/$(basename "$f")"; done
install -D -m 644 join-service/deploy/ox-bbb-join.service  "$ROOT/lib/systemd/system/ox-bbb-join.service"
install -D -m 644 join-service/deploy/apache-ox-bbb.conf   "$ROOT/etc/apache2/conf-available/ox-bbb.conf"
install -D -m 644 join-service/deploy/env.example          "$ROOT/usr/share/ox-bbb/env.example"
install -D -m 644 README.md                                "$ROOT/usr/share/doc/ox-bbb/README.md"
if [ -f LICENSE ]; then install -D -m 644 LICENSE "$ROOT/usr/share/doc/ox-bbb/copyright"; fi

install -d "$ROOT/DEBIAN"
sed -e "s/@VERSION@/$VERSION/" -e "s#@MAINTAINER@#$MAINTAINER#" packaging/DEBIAN/control > "$ROOT/DEBIAN/control"
install -m 644 packaging/DEBIAN/conffiles "$ROOT/DEBIAN/conffiles"
for s in postinst prerm postrm; do install -m 755 "packaging/DEBIAN/$s" "$ROOT/DEBIAN/$s"; done

mkdir -p dist
dpkg-deb --root-owner-group -Zxz --build "$ROOT" "dist/ox-bbb_${VERSION}_all.deb"
