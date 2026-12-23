/**
 * How the interface gets in without a key.
 *
 * Any web page the user visits can try to call 127.0.0.1, so it takes three things: a cookie that only the page served
 * from here gets and other sites cannot send, an address that is really this machine (another name could be made to
 * point to it) and, to change anything, that the request comes from the page itself.
 */

import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";

export class Session {
  #token = new Uint8Array(crypto.getRandomValues(new Uint8Array(32))).toHex();
  readonly #hosts: string[];
  /** Of the cookie. It is also how another Astral knows that there is one here. */
  readonly name: string;

  constructor(port: number) {
    this.#hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    this.name = `astral_${port}`; // cookies do not tell ports apart
  }

  /** The address bar says this machine, not a name that points to it. */
  isHere(c: Context): boolean {
    return this.#hosts.includes(c.req.header("host") ?? "");
  }

  open(c: Context) {
    setCookie(c, this.name, this.#token, { httpOnly: true, sameSite: "Strict", path: "/" });
  }

  allows(c: Context): boolean {
    if (!this.isHere(c) || getCookie(c, this.name) !== this.#token) return false;
    const origin = c.req.header("origin");
    if (origin) return origin === `http://${c.req.header("host")}`;
    return c.req.method === "GET" &&
      ["same-origin", "none", undefined].includes(c.req.header("sec-fetch-site"));
  }
}
