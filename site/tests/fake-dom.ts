import { readFileSync } from "node:fs";

type Listener = (event: unknown) => void;

export class FakeElement {
  children: (FakeElement | string)[] = [];
  className = "";
  hidden = false;
  type = "";
  href = "";
  readonly tag: string;
  private attributes = new Map<string, string>();
  private listeners = new Map<string, Listener[]>();

  constructor(tag = "") {
    this.tag = tag;
  }

  get classList() {
    const names = () => this.className.split(" ").filter(Boolean);
    return {
      contains: (name: string): boolean => names().includes(name),
      add: (name: string): void => {
        this.className = [...new Set([...names(), name])].join(" ");
      },
      remove: (name: string): void => {
        this.className = names()
          .filter((each) => each !== name)
          .join(" ");
      },
    };
  }

  get text(): string {
    return this.children.map((child) => (typeof child === "string" ? child : child.text)).join("");
  }

  append(...children: (FakeElement | string)[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: (FakeElement | string)[]): void {
    this.children = children;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "class") this.className = value;
  }

  getAttribute(name: string): string | undefined {
    return this.attributes.get(name);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  fire(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  all(matches: (element: FakeElement) => boolean): FakeElement[] {
    const below = this.children.flatMap((child) =>
      typeof child === "string" ? [] : child.all(matches),
    );
    return matches(this) ? [this, ...below] : below;
  }
}

export class FakeKeyboardEvent {
  prevented = false;
  readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  preventDefault(): void {
    this.prevented = true;
  }
}

class FakeDiv extends FakeElement {}
class FakeButton extends FakeElement {}
class FakeParagraph extends FakeElement {}

const KINDS: Record<string, typeof FakeElement> = {
  div: FakeDiv,
  button: FakeButton,
  p: FakeParagraph,
};

export function installPage(file: string): (id: string) => FakeElement {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const ids = new Map<string, FakeElement>();
  for (const [, tag = "", id = "", rest = ""] of source.matchAll(
    /<([a-z]+) id="([\w-]+)"([^>]*)>/g,
  )) {
    const Kind = KINDS[tag] ?? FakeElement;
    const element = new Kind(tag);
    element.hidden = /\shidden\b/.test(rest);
    for (const [, name = "", value = ""] of rest.matchAll(/\s([\w-]+)="([^"]*)"/g)) {
      element.setAttribute(name, value);
    }
    ids.set(id, element);
  }
  const document = {
    getElementById: (id: string) => ids.get(id) ?? null,
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_namespace: string, tag: string) => new FakeElement(tag),
    querySelectorAll: (selector: string) => {
      const names = selector.split(".").filter(Boolean);
      return [...ids.values()].flatMap((root) =>
        root.all((element) => names.every((name) => element.classList.contains(name))),
      );
    },
  };
  Object.assign(globalThis, {
    document,
    HTMLElement: FakeElement,
    HTMLDivElement: FakeDiv,
    HTMLButtonElement: FakeButton,
    HTMLParagraphElement: FakeParagraph,
    KeyboardEvent: FakeKeyboardEvent,
  });
  return (id) => {
    const element = ids.get(id);
    if (!element) throw new Error(`${file} has no #${id}`);
    return element;
  };
}
