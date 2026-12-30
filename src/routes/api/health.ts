import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        return new Response(JSON.stringify({ ok: true, service: "lumen" }), {
          headers: { "content-type": "application/json" },
        });
      },
    },
  },
});
