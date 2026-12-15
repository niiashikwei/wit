// Test preload (PRIV-3): every way out to the network logs what tried it to $WIT_NET_LOG and throws.
import { appendFileSync } from "node:fs";
import dgram from "node:dgram";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import net from "node:net";
import tls from "node:tls";
import { syncBuiltinESMExports } from "node:module";

const log = process.env.WIT_NET_LOG;
const deny = (what) => (...args) => {
  if (log) appendFileSync(log, `${process.argv.slice(1).join(" ")} :: ${what} ${String(args[0]).slice(0, 80)}\n`);
  throw new Error(`network call in a test of a no-network part: ${what}`);
};
for (const [mod, names, label] of [
  [http, ["request", "get"], "http"], [https, ["request", "get"], "https"], [http2, ["connect"], "http2"],
  [net, ["connect", "createConnection"], "net"], [tls, ["connect"], "tls"], [dgram, ["createSocket"], "dgram"],
  [dns, ["lookup", "resolve", "resolve4", "resolve6"], "dns"], [dns.promises, ["lookup", "resolve"], "dns.promises"],
]) for (const n of names) mod[n] = deny(`${label}.${n}`);
net.Socket.prototype.connect = deny("net.Socket.connect");
globalThis.fetch = deny("fetch");
globalThis.WebSocket = function () { deny("WebSocket")(); };
syncBuiltinESMExports();
