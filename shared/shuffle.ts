/**
 * Shuffle-bag ordering for the slideshow: every photo is shown once before any repeats,
 * newly added photos jump the queue, and the same photo never shows twice in a row.
 */
export class ShuffleBag {
  private queue: string[] = [];
  private known = new Set<string>();
  private last: string | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  /** Updates the set of photos. Removed ones leave the queue; new ones go to the front. */
  setItems(ids: readonly string[]): void {
    const next = new Set(ids);
    const added = [...next].filter((id) => !this.known.has(id));
    this.queue = [...this.shuffle(added), ...this.queue.filter((id) => next.has(id))];
    this.known = next;
  }

  next(): string | null {
    if (this.known.size === 0) return null;
    if (this.queue.length === 0) {
      this.queue = this.shuffle([...this.known]);
      if (this.queue.length > 1 && this.queue[0] === this.last) {
        this.queue.push(this.queue.shift()!);
      }
    }
    const id = this.queue.shift()!;
    this.last = id;
    return id;
  }

  private shuffle(items: string[]): string[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  }
}
