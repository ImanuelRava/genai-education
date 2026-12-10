import { createApp } from './server/app.js';

const app = createApp();
const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const HOST = '0.0.0.0';

if (!process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log(`GenAI Research Platform running at http://${HOST}:${PORT}`);
  });
}

export default app;
