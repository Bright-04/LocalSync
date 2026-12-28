interface Env {
  API: Fetcher;
}

/** Hands every /api request, WebSockets included, to the room Worker. */
export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
