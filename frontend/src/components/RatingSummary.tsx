import type { RatingSummary as Summary } from '../api/client';

export default function RatingSummary({ rating_average, rating_count }: Summary) {
  if (rating_count === 0 || rating_average === null) return <p>No ratings yet</p>;
  const average = rating_average.toFixed(1);
  return (
    <p>
      <span role="img" aria-label={`${average} out of 5 stars, ${rating_count} ${rating_count === 1 ? 'rating' : 'ratings'}`}>
        <span aria-hidden="true">{average} ★ ({rating_count})</span>
      </span>
    </p>
  );
}
