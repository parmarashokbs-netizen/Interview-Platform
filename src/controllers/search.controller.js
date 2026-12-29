import { getAnalytics } from '../services/analytics.service.js';
import * as search from '../services/search.service.js';

export async function searchQuestions(req, res) {
  res.json(await search.searchQuestions(req.user.id, req.validQuery));
}

export async function searchAnswers(req, res) {
  res.json(await search.searchAnswers(req.user.id, req.validQuery));
}

export async function getMyAnalytics(req, res) {
  res.json(await getAnalytics(req.user.id));
}
