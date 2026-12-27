import { loadRatings, ratingsOn, showRating } from './ratings.js';
if (ratingsOn) loadRatings().then((all) => { for (const el of document.querySelectorAll('[data-rating]')) showRating(el, all[el.dataset.rating]); });
