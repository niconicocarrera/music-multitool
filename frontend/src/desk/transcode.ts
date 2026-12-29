// Writes one ffmpeg command and touches no file, like dj-transcode.pages.dev.

export type From = 'flac' | 'wav' | 'aiff'
export type To = 'mp3' | 'aiff'
export type Job = { from: From[]; to: To; src: string; dest: string }

const EXTENSIONS: Record<From, string[]> = { flac: ['flac'], wav: ['wav'], aiff: ['aiff', 'aif'] }
const COVER = "-map 0:a:0 -map '0:v?' -c:v copy -disposition:v attached_pic -map_metadata 0"

export const FROM = Object.keys(EXTENSIONS) as From[]
export const TO: Record<To, { label: string; note: string; args: string }> = {
  mp3: { label: 'MP3 320', note: 'Plays on every deck.', args: `${COVER} -c:a libmp3lame -b:a 320k -id3v2_version 3 -write_id3v1 1` },
  aiff: { label: 'AIFF', note: '16-bit, no compression, keeps tags and art.', args: `${COVER} -c:a pcm_s16be -af aresample=osf=s16:dither_method=triangular -write_id3v2 1 -id3v2_version 3` },
}
export const FIRST_JOB: Job = { from: ['flac'], to: 'mp3', src: '~/Music/FLAC', dest: '~/Music/DJ ready' }

const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`

/** Quotes a path for the shell, and lets a leading ~ still mean the home folder. */
function shellPath(raw: string) {
  const path = raw.trim() || '.'
  if (path === '~') return '"$HOME"'
  return path.startsWith('~/') ? `"$HOME"${quote(path.slice(1))}` : quote(path)
}

/** What still has to be filled in, or an empty string when the command is ready to copy. */
export function missing({ from, src, dest }: Job) {
  if (!from.length) return 'Pick at least one format to convert from.'
  if (!src.trim()) return 'Fill in the folder to convert.'
  return dest.trim() ? '' : 'Fill in where to put the copies.'
}

/**
 * Each copy is written under a temporary name and renamed once it is whole, so a failed or stopped
 * run never leaves a broken file that the next run would skip.
 */
export function command(job: Job) {
  const gap = missing(job)
  if (gap) return `# ${gap}`
  const { from, to, src, dest } = job
  const names = from.flatMap((f) => EXTENSIONS[f]).map((e) => `-iname '*.${e}'`).join(' -o ')
  // A file that is already in the target format is copied as it is.
  const same = to === 'aiff' && from.includes('aiff')
  const convert = `ffmpeg -nostdin -loglevel error -y -i "$f" \\
      ${TO[to].args} \\
      "$tmp"`
  return `(
  SRC=${shellPath(src)}
  DEST=${shellPath(dest)}
  command -v ffmpeg >/dev/null || { echo "Install ffmpeg first"; exit 1; }
  [ -d "$SRC" ] || { echo "No folder at $SRC"; exit 1; }
  mkdir -p "$DEST" && DEST="$(cd "$DEST" && pwd)" || exit 1
  cd "$SRC" || exit 1
  find . -type f \\( ${names} \\) -not -name '._*' -print0 |
  while IFS= read -r -d '' f; do
    f="\${f#./}"; out="$DEST/\${f%.*}.${to}"; tmp="\${out%/*}/._part.${to}"
    case "$PWD/$f" in "$DEST"/*) [ "$DEST" = "$PWD" ] || continue;; esac
    [ -e "$out" ] && { echo "skip    $f (\${out##*/} is already there)"; continue; }
    mkdir -p "\${out%/*}"; echo "\${f##*.} to ${to}  $f"
    ${same ? `case "$f" in *.[aA][iI][fF]|*.[aA][iI][fF][fF]) cp "$f" "$tmp";; *) ${convert};; esac` : convert} && mv "$tmp" "$out" || { echo "FAILED  $f"; rm -f "$tmp"; }
  done
  echo "Done. The copies are in $DEST"
)`
}
