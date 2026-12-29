// Writes one ffmpeg command and touches no file, like dj-transcode.pages.dev.

export type From = 'flac' | 'wav' | 'aiff'
export type To = 'mp3' | 'aiff'
export type Job = { from: From[]; to: To; src: string; dest: string }

const EXTENSIONS: Record<From, string[]> = { flac: ['flac'], wav: ['wav'], aiff: ['aiff', 'aif'] }
const COVER = "-map 0:a:0 -map '0:v?' -c:v copy -disposition:v attached_pic -map_metadata 0"

export const FROM = Object.keys(EXTENSIONS) as From[]
export const TO: Record<To, { label: string; note: string; args: string }> = {
  mp3: { label: 'MP3 320', note: 'Plays on every deck.', args: `${COVER} -c:a libmp3lame -b:a 320k -id3v2_version 3 -write_id3v1 1` },
  aiff: { label: 'AIFF', note: 'Lossless, keeps tags and art.', args: `${COVER} -c:a pcm_s16be -write_id3v2 1 -id3v2_version 3` },
}
export const FIRST_JOB: Job = { from: ['flac'], to: 'mp3', src: '~/Music/FLAC', dest: '~/Music/DJ ready' }

const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`

/** Quotes a path for the shell, and lets a leading ~ still mean the home folder. */
function shellPath(raw: string) {
  const path = raw.trim() || '.'
  if (path === '~') return '"$HOME"'
  return path.startsWith('~/') ? `"$HOME"${quote(path.slice(1))}` : quote(path)
}

export function command({ from, to, src, dest }: Job) {
  if (!from.length) return '# Pick at least one format to convert from'
  const names = from.flatMap((f) => EXTENSIONS[f]).map((e) => `-iname '*.${e}'`).join(' -o ')
  return `(
  SRC=${shellPath(src)}
  DEST=${shellPath(dest)}
  cd "$SRC" || exit 1
  find . -type f \\( ${names} \\) -print0 |
  while IFS= read -r -d '' f; do
    f="\${f#./}"; out="$DEST/\${f%.*}.${to}"
    [ -e "$out" ] && { echo "skip    $f"; continue; }
    mkdir -p "\${out%/*}"; echo "convert $f"
    ffmpeg -nostdin -loglevel error -n -i "$f" \\
      ${TO[to].args} \\
      "$out" || echo "FAILED  $f"
  done
)`
}
