/**
 * The name of a conversation, with the names of things as the user has written them. The small model cannot copy the ones it
 * does not know: "svartpilen 250" became "Black Scholes VPI 250". The number tells which one it is.
 */

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const withItsNames = (title: string, said: string): string =>
  title.replace(/((?:\p{Lu}[\p{L}\p{M}]*[ -])+)(\d{2,})(?!\d)/gu, (all, _, number) => {
    const own = said.match(new RegExp(`([\\p{L}\\p{M}]{4,})[ -]${number}(?!\\d)`, "u"))?.[1];
    if (!own || plain(title).includes(plain(own))) return all;
    return `${own[0].toUpperCase()}${own.slice(1)} ${number}`;
  });
