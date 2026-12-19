import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from './api.js';

type Exam = { id: string; name: string };
type Page = { exams: Exam[]; nextCursor?: string | null };
export function ExamPicker({ token, subject, admin = false, value, onChange }: {
  token: string; subject: string; admin?: boolean; value: string; onChange: (id: string) => void;
}) {
  const query = useInfiniteQuery({
    queryKey: ['exam-options', subject, admin], initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page>(admin
      ? `/admin/source-exams${pageParam ? `?cursor=${pageParam}` : ''}` : '/me/exams', token),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const exams = query.data?.pages.flatMap(page => page.exams) ?? [];
  return <div className="exam-picker">
    <label>Examination<select value={value} onChange={event => onChange(event.target.value)} disabled={query.isPending}>
      {!exams.some(exam => exam.id === value) && <option value={value}>{query.isPending ? 'Loading examinations…' : 'Choose an examination'}</option>}
      {exams.map((exam, index) => <option key={exam.id} value={exam.id}>{exam.name}
        {exams.filter(other => other.name === exam.name).length > 1 ? ` · Test ${index + 1}` : ''}
      </option>)}
    </select></label>
    {query.hasNextPage && <button className="text-button" disabled={query.isFetchingNextPage} onClick={() => { void query.fetchNextPage(); }}>Load more examinations</button>}
    {query.error && <div role="alert"><p>We couldn’t load examinations. Please try again.</p><button className="secondary" onClick={() => { void query.refetch(); }}>Try again</button></div>}
  </div>;
}
