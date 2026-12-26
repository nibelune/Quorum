import { type ClientMessage, type ErrorCode, PROTOCOL_VERSION, ServerMessage } from "@quorum/protocol";
import { clockOffset, offsetSample } from "./clock.ts";
import { reduceView, type View } from "./view.ts";

const CLOCK_SAMPLES = 5;
// Pendant un déploiement, web et realtime peuvent un temps ne pas avoir la même version du protocole :
// on ne recharge la page qu'une fois par minute, pour ne pas boucler.
const RELOAD_KEY = "quorum:reloaded-at";
const RELOAD_INTERVAL_MS = 60_000;
// Une connexion qui a tenu remet le délai de reconnexion à zéro. Une connexion refusée aussitôt (protocole d'une autre
// version, jeton expiré) l'allonge : les clients ne bouclent pas pendant un déploiement.
const STABLE_CONNECTION_MS = 5000;

const phaseOf = (view: View | null) => (view && "stage" in view ? view.stage.phase : null);

interface Options {
  token?: string | undefined;
  onOpen?: (game: GameConnection) => void;
  // À chaque snapshot, avant la mise à jour de `view` : vue de visiteur après `lookup`, puis de joueur ou d'animateur.
  onSnapshot?: (game: GameConnection, view: View) => void;
  onWelcome?: (token: string) => void;
  onError?: (code: ErrorCode) => void;
  // Écran public : redemande un jeton animateur à l'API quand le sien a expiré.
  refreshToken?: () => Promise<string>;
}

// Connexion de jeu partagée par l'écran public, la télécommande et l'app joueur. Après une coupure, elle se reconnecte
// (n'importe quel nœud fait l'affaire) et reprend là où elle en était grâce à `lastSeq`.
export class GameConnection {
  view: View | null = $state.raw(null);
  status: "connecting" | "open" | "reconnecting" | "closed" | "kicked" = $state("connecting");
  error: ErrorCode | null = $state(null);
  // Écart avec l'horloge du serveur : les comptes à rebours s'alignent sur ses échéances absolues.
  clockOffset = $state(0);
  #clockSamples: number[] = [];
  #seq = 0;
  #token: string | undefined;
  // Une réponse envoyée juste avant une coupure peut se perdre : sans accusé de réception, elle est renvoyée après la reconnexion.
  #pendingAnswer: string | null = null;
  #attempt = 0;
  #stopped = false;
  #options: Options;
  #socket: WebSocket;

  constructor(options: Options = {}) {
    this.#options = options;
    this.#token = options.token;
    this.#socket = this.#connect();
  }

  // Pendant une reconnexion, les écrans désactivent leurs boutons : rien n'est envoyé sur une socket qui n'est pas ouverte.
  send(message: ClientMessage): void {
    this.error = null;
    const text = JSON.stringify(message);
    if (message.type === "answer" || message.type === "order" || message.type === "word") this.#pendingAnswer = text;
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(text);
  }

  close(): void {
    this.#stopped = true;
    this.#socket.close();
  }

  #connect(): WebSocket {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    let openedAt: number | null = null;
    socket.addEventListener("open", () => {
      const first = this.status === "connecting";
      this.status = "open";
      openedAt = Date.now();
      this.send({ type: "hello", protocolVersion: PROTOCOL_VERSION, token: this.#token, lastSeq: this.view ? this.#seq : undefined });
      if (this.#pendingAnswer) socket.send(this.#pendingAnswer);
      this.#clockSamples = [];
      this.#ping();
      if (first) this.#options.onOpen?.(this);
    });
    socket.addEventListener("message", (event) => {
      this.#receive(event.data);
    });
    socket.addEventListener("close", () => {
      if (this.#stopped || this.status === "kicked") return;
      // Sans jeton (le joueur n'a pas encore été accepté), il n'y a rien à reprendre.
      if (!this.#token) {
        this.status = "closed";
        return;
      }
      this.status = "reconnecting";
      if (openedAt !== null && Date.now() - openedAt > STABLE_CONNECTION_MS) this.#attempt = 0;
      const delay = Math.min(5000, 250 * 2 ** this.#attempt++) * (0.5 + Math.random() / 2);
      setTimeout(() => {
        if (!this.#stopped) this.#socket = this.#connect();
      }, delay);
    });
    return socket;
  }

  #receive(data: unknown): void {
    const parsed = ServerMessage.safeParse(typeof data === "string" ? JSON.parse(data) : null);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === "reload" && Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) > RELOAD_INTERVAL_MS) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      location.reload();
    }
    if (message.type === "welcome") {
      this.#token = message.token;
      this.#options.onWelcome?.(message.token);
    }
    if (message.type === "pong") this.#measure(message.t, message.serverTime);
    if (message.type === "snapshot") this.#options.onSnapshot?.(this, message.view);
    if (message.type === "answer_received" || message.type === "question_ended") this.#pendingAnswer = null;
    if (message.type === "error") this.#fail(message.code);
    const phase = phaseOf(this.view);
    ({ view: this.view, seq: this.#seq } = reduceView({ view: this.view, seq: this.#seq }, message));
    // Une erreur concerne l'étape où elle est survenue.
    if (phaseOf(this.view) !== phase) this.error = null;
  }

  #ping(): void {
    const ping: ClientMessage = { type: "ping", t: Date.now() };
    this.#socket.send(JSON.stringify(ping));
  }

  #measure(sentAt: number, serverTime: number): void {
    this.#clockSamples.push(offsetSample(sentAt, Date.now(), serverTime));
    if (this.#clockSamples.length < CLOCK_SAMPLES) this.#ping();
    else this.clockOffset = clockOffset(this.#clockSamples);
  }

  #fail(code: ErrorCode): void {
    // La réponse renvoyée après une coupure était bien arrivée : c'est une réponse enregistrée, pas une erreur.
    if (code === "already_answered") {
      this.#pendingAnswer = null;
      return;
    }
    const { refreshToken } = this.#options;
    // La fermeture relance la connexion avec le nouveau jeton. Si l'API ne répond pas (redéploiement), la connexion
    // suivante sera refusée à son tour et redemandera un jeton, avec un délai qui s'allonge.
    if (code === "invalid_token" && refreshToken) {
      void refreshToken()
        .then(
          (token) => {
            this.#token = token;
          },
          () => undefined,
        )
        .finally(() => {
          this.#socket.close();
        });
      return;
    }
    if (code === "kicked") this.status = "kicked";
    else this.error = code;
    this.#options.onError?.(code);
  }
}
