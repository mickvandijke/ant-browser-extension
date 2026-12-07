interface Waiter {
  readonly fileSize: number;
  readonly large: boolean;
  readonly order: number;
  readonly start: () => void;
}

/**
 * Orders background reads so small files finish first. Reads of smaller files
 * start before reads of larger ones, at most `maxActive` run at once, and
 * while any smaller-file read is running or waiting, large files are limited
 * to one read between them. A large file alone gets every slot.
 */
export class ReadScheduler {
  readonly #maxActive: number;
  readonly #largeFileBytes: number;
  readonly #waiting: Waiter[] = [];
  #order = 0;
  #activeSmall = 0;
  #activeLarge = 0;

  constructor(maxActive: number, largeFileBytes: number) {
    this.#maxActive = maxActive;
    this.#largeFileBytes = largeFileBytes;
  }

  get active(): number {
    return this.#activeSmall + this.#activeLarge;
  }

  get waiting(): number {
    return this.#waiting.length;
  }

  async run<Value>(fileSize: number, task: () => Promise<Value>): Promise<Value> {
    const large = fileSize > this.#largeFileBytes;
    await new Promise<void>((start) => {
      this.#waiting.push({ fileSize, large, order: this.#order++, start });
      this.#pump();
    });
    try {
      return await task();
    } finally {
      if (large) this.#activeLarge -= 1;
      else this.#activeSmall -= 1;
      this.#pump();
    }
  }

  #pump(): void {
    this.#waiting.sort((a, b) => a.fileSize - b.fileSize || a.order - b.order);
    let index = 0;
    while (index < this.#waiting.length && this.active < this.#maxActive) {
      const waiter = this.#waiting[index]!;
      const smallerWork = this.#activeSmall > 0 || this.#waiting.some((other) => !other.large);
      if (waiter.large && this.#activeLarge > 0 && smallerWork) {
        index += 1;
        continue;
      }
      this.#waiting.splice(index, 1);
      if (waiter.large) this.#activeLarge += 1;
      else this.#activeSmall += 1;
      waiter.start();
    }
  }
}
