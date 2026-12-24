#!/bin/bash
# Botni Apps Script'ga o'rnatadi yoki yangilaydi (Mac, Terminal):
#   bash install-mac.sh [SCRIPT_ID]
# SCRIPT_ID — script.google.com/home/projects/<SCRIPT_ID>/edit havolasidagi uzun kod.
# Berilmasa, skript yonidagi script-id.txt dan o'qiladi (zip ichida tayyor).
# Node.js bo'lmasa, nodejs.org dan ~/.joiz-bot ga olinadi: parol va o'rnatish oynasi yo'q.
#
# Eski kod avval ~/joiz-bot-zaxira ga saqlanadi. Mavjud deploy yangilanadi, yangisi
# yaratilmaydi: URL va webhook o'zgarmaydi. Bot tokeni kerak emas va so'ralmaydi.
# (macOS bash 3.2 bilan ishlaydi; CLASP o'zgaruvchisi faqat sinov uchun.)
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_ID="${1:-$(cat "$HERE/script-id.txt" 2>/dev/null | tr -d '[:space:]')}"
CLASP="${CLASP:-npx --yes @google/clasp@3.4.1}"
EDITOR_URL="https://script.google.com/home/projects/$SCRIPT_ID/edit"

say()  { printf '\n%s\n' "$1"; }
stop() { printf '\n❌ %s\n' "$1" >&2; exit 1; }
show() { if command -v open >/dev/null 2>&1; then open "$1" >/dev/null 2>&1; fi; }

# --- Tekshiruv ---------------------------------------------------------------
case "$SCRIPT_ID" in
  ''|*[!A-Za-z0-9_-]*) stop "Script ID kerak: bash install-mac.sh <SCRIPT_ID>" ;;
esac
# Zip ichida "dist" skript yonida, repoda bir papka yuqorida.
DIST="$HERE/dist"; [ -d "$DIST" ] || DIST="$HERE/../dist"
for f in Code.gs MiniApp.html AdminPage.html appsscript.json; do
  [ -s "$DIST/$f" ] || stop "Fayl topilmadi: dist/$f. Zip'ni to'liq oching."
done
WORK="$(mktemp -d)" || stop "Vaqtinchalik papka yaratilmadi."
trap 'rm -rf "$WORK"' EXIT

# --- Node.js -------------------------------------------------------------------
TOOLS="$HOME/.joiz-bot" # yuklangan Node.js shu yerda qoladi, keyingi safar qayta olinmaydi
node_ok() { command -v node >/dev/null 2>&1 && command -v npx >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 20 ]; }
for d in "$TOOLS"/node-v*/bin; do [ -x "$d/node" ] && PATH="$d:$PATH"; done
if ! node_ok; then
  say "Node.js topilmadi, nodejs.org dan olinyapti (≈50 MB, bir marta)"
  case "$(uname -m)" in arm64|aarch64) ARCH=arm64 ;; *) ARCH=x64 ;; esac
  URL_BASE="https://nodejs.org/dist/latest-v22.x"
  MANUAL="nodejs.org dan LTS (.pkg) ni o'rnating, Terminalni qayta ochib shu buyruqni takrorlang."
  curl -fsSL "$URL_BASE/SHASUMS256.txt" -o "$WORK/sums" || stop "nodejs.org ochilmadi. Internetni tekshiring yoki $MANUAL"
  LINE="$(grep -E "node-v[0-9.]+-${NODE_OS:-darwin}-$ARCH\.tar\.gz\$" "$WORK/sums" | head -1)"
  FILE="${LINE##* }"
  [ -n "$FILE" ] || stop "Shu Mac uchun Node.js topilmadi. $MANUAL"
  curl -fL --progress-bar "$URL_BASE/$FILE" -o "$WORK/$FILE" || stop "Node.js yuklanmadi. Qayta urinib ko'ring yoki $MANUAL"
  SUM="$( (shasum -a 256 "$WORK/$FILE" 2>/dev/null || sha256sum "$WORK/$FILE") | cut -d' ' -f1)"
  [ "$SUM" = "${LINE%% *}" ] || stop "Yuklangan fayl nazorat summasiga mos emas, ishlatilmadi. Qayta urinib ko'ring."
  { mkdir -p "$TOOLS" && tar -xzf "$WORK/$FILE" -C "$TOOLS"; } || stop "Node.js ochilmadi. $MANUAL"
  PATH="$TOOLS/${FILE%.tar.gz}/bin:$PATH"
  hash -r
  node_ok || stop "Node.js ishga tushmadi. $MANUAL"
fi
export PATH
project() { # $1 — papka: shu Apps Script loyihasiga bog'laydi
  mkdir -p "$1" && printf '{"scriptId":"%s","rootDir":"."}\n' "$SCRIPT_ID" > "$1/.clasp.json"
}

# --- Google hisobi -------------------------------------------------------------
if [ ! -f "$HOME/.clasprc.json" ]; then
  say "1/5  Google'ga kirish. Brauzer ochiladi: bot loyihasi turgan hisobni tanlab, hamma ruxsatni belgilang."
  $CLASP login || stop "Google'ga kirib bo'lmadi. Buyruqni qayta ishga tushiring."
else
  say "1/5  Google'ga avval kirilgan."
fi

# --- Zaxira ----------------------------------------------------------------------
BACKUP="$HOME/joiz-bot-zaxira/$(date +%Y-%m-%d_%H-%M-%S)"
say "2/5  Hozirgi kod saqlanyapti: $BACKUP"
project "$BACKUP" || stop "Zaxira papkasini yaratib bo'lmadi."
if ! (cd "$BACKUP" && $CLASP pull) || [ ! -s "$BACKUP/appsscript.json" ]; then
  show "https://script.google.com/home/usersettings"
  stop "Loyihani o'qib bo'lmadi, hech narsa o'zgartirilmadi. Tekshiring:
   - script.google.com/home/usersettings sahifasida Google Apps Script API: On (yoqqach 1-2 daqiqa kuting)
   - bot loyihasi turgan Google hisobi bilan kirgansiz (almashtirish: npx @google/clasp@3.4.1 logout)
   - Script ID to'g'ri"
fi

# --- Mavjud deploy ------------------------------------------------------------------
# Kod yuklashdan oldin topiladi: topilmasa loyiha o'zgarishsiz qoladi.
(cd "$BACKUP" && $CLASP --json list-deployments) > "$WORK/deployments.json" || stop "Deploylar ro'yxatini olib bo'lmadi, hech narsa o'zgartirilmadi."
# Versiyasiz deploy — @HEAD (sinov), u Telegram ishlatadigan manzil emas.
IDS="$(node -e '
  const text = require("fs").readFileSync(process.argv[1], "utf8");
  JSON.parse(text.slice(text.indexOf("["))).filter((d) => d.versionNumber).forEach((d) => console.log(d.deploymentId));
' "$WORK/deployments.json")" || stop "Deploylar ro'yxati o'qilmadi, hech narsa o'zgartirilmadi."
[ -n "$IDS" ] || stop "Bu loyihada Web App deploy yo'q. README'dagi 'Deploy va webhook' qadamini bajaring."
if [ "$(printf '%s\n' "$IDS" | wc -l | tr -d ' ')" = "1" ]; then
  DEPLOY_ID="$IDS"
else
  say "Loyihada bir nechta deploy bor. Bot ishlatadigani kerak:
muharrirda Project Settings → Script Properties → WEB_APP_URL qiymatini (https://…/exec) nusxalab shu yerga qo'ying va Enter bosing:"
  read -r URL || URL=""
  DEPLOY_ID="$(printf '%s' "$URL" | tr -d '[:space:]' | sed -e 's#^.*/s/##' -e 's#/.*$##')"
  if [ -z "$DEPLOY_ID" ] || ! printf '%s\n' "$IDS" | grep -Fxq -- "$DEPLOY_ID"; then
    stop "Bu manzil loyihadagi deploylar ichida yo'q, hech narsa o'zgartirilmadi."
  fi
fi

# --- Yangi kod ------------------------------------------------------------------------
say "3/5  Yangi kod yuklanyapti"
project "$WORK/new" || stop "Vaqtinchalik papka yaratilmadi."
cp "$DIST/Code.gs" "$DIST/MiniApp.html" "$DIST/AdminPage.html" "$DIST/appsscript.json" "$WORK/new/" || stop "Fayllar nusxalanmadi."
(cd "$WORK/new" && $CLASP push --force) || stop "Kod yuklanmadi. Jonli bot eski holatda ishlayapti. Zaxira: $BACKUP"
# Haqiqatan yuklanganini qayta o'qib tekshiramiz.
project "$WORK/check"
(cd "$WORK/check" && $CLASP pull) >/dev/null
[ -s "$WORK/check/AdminPage.html" ] || stop "Yuklangan kod tasdiqlanmadi. Jonli bot eski holatda ishlayapti. Zaxira: $BACKUP"

# --- Ruxsat ---------------------------------------------------------------------------
say "4/5  Endi ruxsat bering (buni faqat siz qila olasiz). Brauzerda muharrir ochiladi:
   1. Sahifani yangilang (⌘R), chapda Code.gs ni tanlang.
   2. Tepadagi ro'yxatdan  setup  funksiyasini tanlab, Run bosing.
   3. Review permissions → hisobingiz → (ogohlantirish chiqsa: Advanced → Go to …) → Allow.
   4. Pastda 'Execution completed' chiqishini kuting.
   $EDITOR_URL"
show "$EDITOR_URL"
printf '\nTayyor bo‘lsa  ha  deb yozib Enter bosing: '
read -r ANSWER || ANSWER=""
case "$ANSWER" in
  [Hh][Aa]*) ;;
  *) stop "Deploy qilinmadi, jonli bot eski holatda ishlayapti. Ruxsat bergach, shu buyruqni qayta ishga tushiring." ;;
esac

# --- Deploy ------------------------------------------------------------------------------
say "5/5  Jonli versiya yangilanyapti"
(cd "$WORK/new" && $CLASP update-deployment "$DEPLOY_ID" -d "$(date +%d.%m.%Y)") || stop "Deploy yangilanmadi. Muharrirda: Deploy → Manage deployments → Edit → New version."

say "✅ O'rnatildi. Oxirgi qadamlar:
   1. Muharrirda  setBotUi , keyin  installTriggers  funksiyalarini ishga tushiring.
   2. Botga  TTD  yozib javobini, keyin  /admin  ni tekshiring.
   3. Admin sahifa → Tizim → 'Profillarni yangilash' (bir marta).
   Eski kod shu yerda: $BACKUP"
