import type { AudioBackend } from "../core/interfaces";

export class WebAudioBackend implements AudioBackend {
  private readonly ctx = new AudioContext();
  private readonly gain = this.ctx.createGain();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly playing = new Map<string, AudioBufferSourceNode>();

  async load(name: string, url: string): Promise<void> {
    const data = await (await fetch(url)).arrayBuffer();
    this.buffers.set(name, await this.ctx.decodeAudioData(data));
  }
  play(name: string, loop = false): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.get(name) ?? null;
    src.loop = loop;
    src.connect(this.gain).connect(this.ctx.destination);
    src.start();
    this.playing.set(name, src);
  }
  stop(name: string): void {
    this.playing.get(name)?.stop();
    this.playing.delete(name);
  }
  setVolume(volume: number): void {
    this.gain.gain.value = volume;
  }
}

export class HtmlAudioBackend implements AudioBackend {
  private readonly clips = new Map<string, HTMLAudioElement>();

  async load(name: string, url: string): Promise<void> {
    const el = new Audio(url);
    el.preload = "auto";
    this.clips.set(name, el);
  }

  play(name: string, loop = false): void {
    const el = this.clips.get(name);
    if (!el) return;
    el.loop = loop;
    void el.play();
  }

  stop(name: string): void {
    const el = this.clips.get(name);
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
  }

  setVolume(volume: number): void {
    throw new Error("setVolume is unsupported on HTMLAudio");
  }
}

export const silentAudio: AudioBackend = {
  async load() {},
  play() {},
  stop() {
    throw new Error("not implemented");
  },
  setVolume(volume: number) {
    console.log(volume);
  },
};
