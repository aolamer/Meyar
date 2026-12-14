# Contract: the egress point

1. A research visit starts its egress point before the browser and before the first robots request. If it cannot start,
   the visit ends before any request, with `egress_unavailable` and a message naming the cause; nothing is written but that
   message.
2. It listens on `127.0.0.1` only, on a port the system picks, and refuses (407) a connection without the visit's token.
3. Every connection, browser or robots, goes through `dial(host, port)`: take the public-address policy's checked
   answers for the host (one lookup per host per visit, shared with the guard), pin them, connect to a pinned address. A host with any answer that is not public, or that does not resolve, is refused
   and counted `not_public`; the browser sees a failed request.
4. An IP literal is checked as an address and never resolved.
5. The browser runs with the proxy, `--proxy-bypass-list=<-loopback>` and
   `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`; WebSockets stay refused by the guard.
6. A response whose server address is not the egress point is refused as `bypassed` and counted (or, if T006 finds that
   Chromium does not report the proxy as the server, a response whose request never reached the proxy).
7. The egress point closes when the visit ends, on every path; a test proves the port is closed after a normal end, a
   budget end, an error and an abort.
8. It never opens encrypted traffic, never keeps a body, and logs host, port and address only.

Tests: the four rebinding patterns, 100 tries each at `dial` and 3 whole visits each for the browser and for robots
(SC-003); a WebRTC attempt to a fixture UDP listener that receives nothing; that the proxy never answers a `CONNECT` with TLS of
its own; that no option, command flag or tool field can skip it; a page asking for a private IP
literal; a connection without the token; a bypass; the start failure; the close on every end.
