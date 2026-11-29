import { LogLoader } from './analyzer';

/** Calls `onLine` for every line of a File, streaming it in chunks so 250 MB logs don't become one string. */
async function eachLine(file: Blob, onLine: (line: string) => void, onBytes: (n: number) => void): Promise<void> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    const lines = (rest + value).split('\n');
    rest = lines.pop() ?? '';
    for (const l of lines) onLine(l);
    onBytes(bytes);
  }
  if (rest) onLine(rest);
}

/** Two streamed passes over the file (see LogLoader). `progress` gets 0..1. */
export async function loadFile(file: Blob, progress: (p: number) => void): Promise<LogLoader> {
  const loader = new LogLoader();
  const size = Math.max(1, file.size);
  let last = 0;
  const tick = (p: number) => {
    const now = performance.now();
    if (now - last > 100) { last = now; progress(p); }
  };
  await eachLine(file, (l) => loader.pass1(l), (n) => tick((n / size) * 0.5));
  loader.endPass1();
  await eachLine(file, (l) => loader.pass2(l), (n) => tick(0.5 + (n / size) * 0.5));
  progress(1);
  return loader;
}
