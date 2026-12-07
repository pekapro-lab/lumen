# Lumen

Estudio de imagen y vídeo por IA (Lumen 5.0): calidad, resolución, duración y sonido siempre seleccionables y enviados tal cual a la generación.

## Arranque

```bash
npm install
npm run dev
```

Abre [http://127.0.0.1:8080](http://127.0.0.1:8080).

## Variables (servidor)

No van en el repo. En el hosting (ver también `.env.example`):

- `SITE_PASSWORD` — puerta de acceso a todo el sitio. En producción, si falta, Lumen se queda cerrado. La entrada es `/acceso`; la cookie es httpOnly y va firmada.
- `ALLOWED_EMAILS` — correos que pueden registrarse o entrar con Better Auth (separados por comas). Si está vacío, no se acepta ninguna cuenta nueva.
- `DAILY_GENERATION_LIMIT` — tope diario total de llamadas a xAI (imagen, vídeo y texto). Por defecto 20. El día es el de Europa/Madrid.
- `DAILY_VIDEO_LIMIT` — tope diario solo de vídeo, por defecto 5, porque el vídeo gasta más crédito. Ponlo igual que `DAILY_GENERATION_LIMIT` si no quieres un tope aparte.
- `XAI_API_KEY` — generación de imagen, vídeo y voz (API de xAI, de pago)
- `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` — pases (opcional)
- `DATABASE_URL` — Postgres (si no hay, usa PGLite). Con el plan Free de Render el servicio se duerme: sin Postgres el cupo diario se reinicia.

## Build

```bash
npm run build
```

## Despliegue (Render, gratuito)

GitHub Pages solo sirve el estático: las funciones de servidor (`/_serverFn`) responden 405. El build normal (sin `GH_PAGES_BASE`) genera un servidor Node con el preset Nitro `render_com`.

No se publica solo. Cuando quieras desplegar:

1. Crea una cuenta gratuita en [Render](https://render.com) (plan Hobby, servicio Web Free). No hace falta tarjeta si te quedas en el cupo.
2. New → Blueprint (o Web Service) y conecta el repo `pekapro-lab/lumen`. Elige la rama que tenga este `render.yaml`.
3. En el dashboard, añade las variables (nunca al repo):
   - `SITE_PASSWORD` — **obligatoria** en Render (producción). Si falta, el sitio queda cerrado.
   - `ALLOWED_EMAILS` — tu correo, si usas el login de Better Auth.
   - `DAILY_GENERATION_LIMIT` — tope diario total (por defecto 20, día de Madrid).
   - `DAILY_VIDEO_LIMIT` — tope diario de vídeos (por defecto 5).
   - `XAI_API_KEY` — generación de imagen, vídeo y voz (API de xAI, de pago; sin ella el estudio carga pero no genera)
   - `DATABASE_URL` — Postgres persistente. Recomendado: [Neon](https://neon.tech) (plan gratuito, 1 GB). Si no está, usa PGLite en memoria y se borra al dormir el servicio (~15 min sin tráfico), incluido el cupo diario. No uses el Postgres gratuito de Render: caduca a los 30 días.
   - `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` — solo si quieres cobrar pases
   - `BETTER_AUTH_SECRET` y `BETTER_AUTH_URL` (la URL pública `https://….onrender.com`) — si activas el login. El login federado (Google/X) también necesita `GROK_AUTH_CLIENT_ID` y `GROK_AUTH_CLIENT_SECRET` del broker de Grok; si no los tienes, deja `VITE_AUTH_ENABLED=false`.
4. Lanza un **Manual Deploy**. `autoDeployTrigger` está en `off` a propósito.
5. En Stripe, el webhook debe apuntar a `https://TU-SERVICIO.onrender.com/api/stripe/webhook`.

Límites del plan gratuito de Render (pueden cambiar): el servicio se duerme a los 15 min sin tráfico y tarda ~1 min en despertar; 750 horas/mes; 0,1 CPU / 512 MB; 5 GB de tráfico de salida al mes en el workspace Hobby. Si pasas de 5 GB y no hay tarjeta, Render apaga el servicio hasta el mes siguiente.

GitHub Pages se puede dejar mientras tanto (la UI estática seguirá en `pekapro-lab.github.io/lumen/`, sin funciones de servidor). Cuando el servicio en Render vaya bien, se puede apagar el workflow `pages.yml` y Pages.
