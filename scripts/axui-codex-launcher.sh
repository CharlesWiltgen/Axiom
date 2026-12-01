#!/bin/sh
set -eu

fail() {
  printf 'axui: %s\n' "$1" >&2
  exit 1
}

checksum() {
  result=$(/usr/bin/env -i /usr/bin/shasum -a 256) || return 1
  [ "${result%% *}" = "$digest" ]
}

archive_bytes() {
  # shellcheck disable=SC2043 # The template expands to the ordered archive part names.
  for part in @ARCHIVE_PARTS@; do
    part_path="$tools/$part"
    [ -f "$part_path" ] && [ ! -L "$part_path" ] && [ -s "$part_path" ] || return 1
    /bin/cat -- "$part_path" || return 1
  done
}

read_runtime() {
  runtime=
  [ ! -L "$published" ] || runtime=$(/usr/bin/readlink "$published") || return 1
  case "$runtime" in
    ''|unpack.??????????/.axui) ;;
    *) return 1 ;;
  esac
  case "$runtime" in
    unpack.*/*/*) return 1 ;;
  esac
  [ -z "$runtime" ] || { [ ! -L "$cache/${runtime%/*}" ] && [ ! -L "$cache/$runtime" ]; }
}

has_executable() {
  [ -f "$1/$entry" ] && [ ! -L "$1/$entry" ] && [ -x "$1/$entry" ]
}

runtime_files() {
  (CDPATH='' cd -- "$1" && LC_ALL=C /usr/bin/find .axui ! -type d | LC_ALL=C /usr/bin/sort)
}

# Temporary-file cleaners delete single files, so the entry point alone proves nothing.
is_complete() {
  has_executable "$1" && runtime_files "${1%/*}" | /usr/bin/cmp -s - "${1%/*}/files"
}

check_directory() {
  checked_path=$1
  shift
  # A deny entry, such as the one macOS puts on home folders, grants nobody access.
  if [ "$platform" = Darwin ] &&
    /bin/ls -lde -- "$checked_path" | /usr/bin/env -i /usr/bin/grep -Eq '^ *[0-9]+: .* allow '; then
    return 1
  fi
  [ -n "$(/usr/bin/find "$checked_path" -prune -type d "$@")" ]
}

digest='@ARCHIVE_SHA256@'
entry='@ENTRY@'
launcher=$0
if [ -L "$launcher" ]; then
  launcher=$(/usr/bin/readlink -f -- "$launcher") || fail 'cannot resolve launcher symlink'
fi
tools=$(CDPATH='' cd -P -- "$(/usr/bin/dirname -- "$launcher")" && pwd -P)
if ! archive_bytes | checksum; then
  fail 'runtime archive is missing or has the wrong checksum; reinstall the Axiom plugin'
fi

uid=$(/usr/bin/id -u)
platform=$(/usr/bin/uname -s)
temp=${TMPDIR:-}
if [ -z "$temp" ]; then
  temp=$(/usr/bin/getconf DARWIN_USER_TEMP_DIR 2>/dev/null) || temp=/tmp
fi
case "$temp" in
  /*) ;;
  *) fail 'temporary directory is not absolute' ;;
esac
temp=$(CDPATH='' cd -P -- "$temp" && pwd -P) || fail 'cannot resolve temporary directory'
remaining=${temp#/}
ancestor=
while [ -n "$remaining" ]; do
  ancestor="$ancestor/${remaining%%/*}"
  check_directory "$ancestor" \( -user 0 -o -user "$uid" \) \( -perm -1000 -o \( ! -perm -0020 ! -perm -0002 \) \) ||
    fail "unsafe temporary directory ancestor: $ancestor"
  case "$remaining" in
    */*) remaining=${remaining#*/} ;;
    *) break ;;
  esac
done
cache="${temp%/}/axiom-axui-$uid"
/bin/mkdir -m 700 -- "$cache" 2>/dev/null || [ -d "$cache" ] || fail "cannot create runtime cache $cache; set TMPDIR to a writable directory"
check_directory "$cache" -user "$uid" -perm 0700 ||
  fail 'runtime cache is not a private directory'

published="$cache/$digest"
if [ -e "$published" ] && [ ! -L "$published" ]; then
  fail 'runtime cache has an invalid entry'
fi
read_runtime || fail 'runtime cache has an invalid target'
if [ -z "$runtime" ] || ! is_complete "$cache/$runtime"; then
  unpack=$(/usr/bin/mktemp -d "$cache/unpack.XXXXXXXXXX") || fail 'cannot prepare runtime cache'
  prepared="${unpack##*/}/.axui"
  trap '/bin/rm -rf -- "$unpack"' EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if ! { archive_bytes > "$unpack/runtime.zip" && checksum < "$unpack/runtime.zip"; }; then
    fail 'runtime archive changed during preparation'
  fi
  (unset UNZIP UNZIPOPT; umask 022; /usr/bin/unzip -q -DD "$unpack/runtime.zip" -d "$unpack") ||
    fail 'cannot unpack runtime archive'
  /bin/rm -- "$unpack/runtime.zip"
  has_executable "$cache/$prepared" || fail 'unpacked runtime is missing its executable'
  runtime_files "$unpack" > "$unpack/files" || fail 'cannot record the unpacked runtime'
  # Once publication starts, a signal must not remove a generation another launcher may be using.
  trap - EXIT
  if /bin/ln -s -n -- "$prepared" "$published" 2>/dev/null; then
    runtime=$prepared
  else
    read_runtime && [ -n "$runtime" ] || fail 'cannot resolve runtime cache'
    if ! is_complete "$cache/$runtime"; then
      /bin/ln -s -- "$prepared" "$unpack/publish" || fail 'cannot prepare runtime cache replacement'
      # shellcheck disable=SC2016
      /usr/bin/env -i /usr/bin/perl -e 'rename($ARGV[0], $ARGV[1]) or die "$!\n"' -- "$unpack/publish" "$published" ||
        fail 'cannot replace incomplete runtime cache'
      runtime=$prepared
    fi
  fi
  # Another launch may already be using a published generation. Only remove our unpublished copy.
  [ "$runtime" = "$prepared" ] || /bin/rm -rf -- "$unpack"
  trap - HUP INT TERM
  /usr/bin/find "$cache" -mindepth 1 -maxdepth 1 -type d -name 'unpack.*' ! -name "${runtime%/*}" -atime +7 \
    -exec /bin/rm -rf -- {} + 2>/dev/null || :
fi
# Keep every file recently used; a read-only cache is still runnable.
/usr/bin/find "$cache/${runtime%/*}" ! -type l -exec /usr/bin/touch -a -c {} + 2>/dev/null || :

exec "$cache/$runtime/$entry" "$@"
