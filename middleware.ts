
import {
  createD3Middleware,
  config as dnaConfig
} from '@d3-inc/d3-dna-vercel-middleware';

export default createD3Middleware();

export const config = {
  ...dnaConfig,
  runtime: 'nodejs'
};
