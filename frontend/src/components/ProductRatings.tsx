import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type Product, type Rating, type RatingSummary as Summary } from '../api/client';
import { ApiError } from '../api/ApiError';
import RatingSummary from './RatingSummary';

type FieldErrors = { stars?: string[]; display_name?: string[]; comment?: string[] };

export default function ProductRatings({ product }: { product: Product }) {
  const [summary, setSummary] = useState<Summary>(product);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [stars, setStars] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState(false);
  const alive = useRef(false);
  const posting = useRef(false);
  const loadVersion = useRef(0);
  const getController = useRef<AbortController>();
  const postController = useRef<AbortController>();

  async function loadRatings() {
    getController.current?.abort();
    const controller = new AbortController();
    getController.current = controller;
    const version = ++loadVersion.current;
    setLoading(true);
    setLoadError('');
    try {
      const response = await api.getRatings(product.id, controller.signal);
      if (!alive.current || version !== loadVersion.current) return;
      setRatings(response.ratings);
      setSummary(response);
    } catch (error) {
      if (!alive.current || version !== loadVersion.current) return;
      setLoadError(error instanceof ApiError && error.status === 404
        ? 'This pizza is no longer available.'
        : 'Could not load recent ratings. Please try again.');
    } finally {
      if (alive.current && version === loadVersion.current) setLoading(false);
    }
  }

  useEffect(() => {
    alive.current = true;
    void loadRatings();
    return () => {
      alive.current = false;
      ++loadVersion.current;
      getController.current?.abort();
      postController.current?.abort();
    };
  }, [product.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (posting.current) return;
    const display_name = name.trim();
    const text = comment.trim();
    const fields: FieldErrors = {};
    if (stars === null || !Number.isInteger(stars) || stars < 1 || stars > 5) fields.stars = ['Choose 1 to 5 stars.'];
    if (display_name.length > 40) fields.display_name = ['Display name must be at most 40 characters.'];
    if (text.length > 280) fields.comment = ['Comment must be at most 280 characters.'];
    setErrors(fields);
    setSuccess('');
    setMessage('');
    if (Object.keys(fields).length) {
      setMessage('Please correct the marked fields.');
      return;
    }
    posting.current = true;
    setPending(true);
    const controller = new AbortController();
    postController.current = controller;
    try {
      const response = await api.submitRating(product.id, { stars: stars!, display_name, comment: text }, controller.signal);
      if (!alive.current) return;
      // An older GET must not replace the new server snapshot.
      ++loadVersion.current;
      getController.current?.abort();
      setLoading(false);
      setLoadError('');
      setRatings(previous => [response.rating, ...previous.filter(rating => rating.id !== response.rating.id)].slice(0, 20));
      setSummary(response);
      setStars(null);
      setName('');
      setComment('');
      setSuccess('Thank you! Your rating was added.');
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof ApiError) {
        setErrors(error.body.details?.fieldErrors ?? {});
        setMessage(error.status === 404 ? 'This pizza is no longer available. Your rating was not added.'
          : [error.body.error, ...(error.body.details?.formErrors ?? [])].filter(Boolean).join(' ') || 'Could not submit your rating. Please try again.');
      } else {
        setMessage('Could not confirm your rating was saved. Your inputs are preserved; check recent ratings before trying again.');
      }
    } finally {
      if (alive.current) {
        posting.current = false;
        setPending(false);
      }
    }
  }

  return (
    <section aria-labelledby="ratings-heading" className="mt-8 space-y-4">
      <h2 id="ratings-heading" className="text-2xl">Pizza ratings</h2>
      <RatingSummary {...summary} />
      <h3 className="text-xl">Recent ratings</h3>
      {loading && <p role="status">Loading recent ratings…</p>}
      {loadError && <div role="alert">{loadError} <button type="button" className="btn-secondary" onClick={() => void loadRatings()}>Retry ratings</button></div>}
      {!loading && !loadError && ratings.length === 0 && <p>Be the first to rate this pizza.</p>}
      {ratings.length > 0 && (
        <ul className="space-y-3" aria-label="Recent ratings">
          {ratings.map(rating => (
            <li key={rating.id} className="card break-words p-4">
              <p className="font-bold">{rating.display_name}</p>
              <p><span role="img" aria-label={`${rating.stars} out of 5 stars`}><span aria-hidden="true">{'★'.repeat(rating.stars)}{'☆'.repeat(5 - rating.stars)}</span></span></p>
              {rating.comment && <p className="whitespace-pre-wrap">{rating.comment}</p>}
              <time dateTime={rating.created_at} className="text-sm text-slate-600">{new Date(rating.created_at).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
      <form noValidate onSubmit={submit} className="card space-y-4 p-4" aria-labelledby="rate-heading" aria-busy={pending}>
        <h3 id="rate-heading" className="text-xl">Rate this pizza</h3>
        <fieldset disabled={pending}>
          <legend>Stars (required)</legend>
          <div className="flex flex-wrap gap-4">
            {[1, 2, 3, 4, 5].map(value => (
              <label key={value} className="flex items-center gap-1">
                <input type="radio" name="stars" value={value} required checked={stars === value}
                  onChange={() => setStars(value)} aria-invalid={!!errors.stars}
                  aria-describedby={errors.stars ? 'stars-error' : undefined}
                  className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-alien-600" />
                {value} {value === 1 ? 'star' : 'stars'}
              </label>
            ))}
          </div>
          {errors.stars && <p id="stars-error" className="text-red-700">{errors.stars.join(' ')}</p>}
        </fieldset>
        <div>
          <label htmlFor="rating-name">Display name (optional)</label>
          <p id="name-help" className="text-sm">Up to 40 characters after trimming. Leave blank for Anonymous.</p>
          <input id="rating-name" className="input" value={name} disabled={pending} onChange={event => setName(event.target.value)}
            aria-invalid={!!errors.display_name} aria-describedby={`name-help${errors.display_name ? ' name-error' : ''}`} />
          {errors.display_name && <p id="name-error" className="text-red-700">{errors.display_name.join(' ')}</p>}
        </div>
        <div>
          <label htmlFor="rating-comment">Comment (optional)</label>
          <p id="comment-help" className="text-sm">Up to 280 characters after trimming.</p>
          <textarea id="rating-comment" className="input" value={comment} disabled={pending} onChange={event => setComment(event.target.value)}
            aria-invalid={!!errors.comment} aria-describedby={`comment-help${errors.comment ? ' comment-error' : ''}`} />
          {errors.comment && <p id="comment-error" className="text-red-700">{errors.comment.join(' ')}</p>}
        </div>
        {message && <p role="alert" className="text-red-700">{message}</p>}
        <p role="status">{success}</p>
        <button type="submit" className="btn-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alien-600" disabled={pending}>
          {pending ? 'Submitting…' : 'Submit rating'}
        </button>
      </form>
    </section>
  );
}
