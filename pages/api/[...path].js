import { routeApi } from '../../server/api-router.js';

export const config = {
  api: {
    bodyParser: false, // body is read in server/api-router.js (needed for multipart uploads)
    externalResolver: true,
    responseLimit: false, // Excel / CIBIL exports can be larger than 4 MB
  },
};

export default function handler(req, res) {
  return routeApi(req, res);
}
