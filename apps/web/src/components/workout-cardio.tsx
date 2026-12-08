import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { CardioSession } from '@ht/shared/wellness';
import { ErrorMessage } from './common';
import { api } from '../services/api';

export function WorkoutCardio({ workoutId }: { workoutId: string }) {
  const cache = useQueryClient();
  const key = ['workout-cardio', workoutId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<CardioSession | null>(`/sessions/${workoutId}/cardio`),
  });
  const [later, setLater] = useState(false);
  const skip = useMutation({
    mutationFn: (id: string) =>
      api<CardioSession>(`/cardio/sessions/${id}`, 'PATCH', {
        status: 'skipped',
      }),
    onSuccess: (session) => {
      cache.setQueryData(key, session);
      void cache.invalidateQueries({ queryKey: ['cardio'] });
      void cache.invalidateQueries({ queryKey: ['wellness-summary'] });
    },
  });
  if (query.isPending) return <p role="status">Carregando etapa de cardio…</p>;
  if (!query.data) return <ErrorMessage error={query.error} />;
  const session = query.data;
  return (
    <section className="panel wellness-panel">
      <h2>
        Musculação concluída · Cardio{' '}
        {session.status === 'pending'
          ? 'pendente'
          : session.status === 'skipped'
            ? 'pulado'
            : 'registrado'}
      </h2>
      {session.status === 'pending' && (
        <div className="wellness-actions">
          <Link className="primary" to={`/cardio?sessao=${session.id}`}>
            Iniciar cardio
          </Link>
          <button
            type="button"
            className="secondary"
            onClick={() => setLater(true)}
          >
            Fazer cardio mais tarde
          </button>
          <button
            type="button"
            className="secondary"
            disabled={skip.isPending}
            onClick={() => skip.mutate(session.id)}
          >
            Pular cardio hoje
          </button>
        </div>
      )}
      {later && session.status === 'pending' && (
        <p role="status">
          Sessão disponível em Cardio, vinculada a este treino.
        </p>
      )}
      <ErrorMessage error={skip.error} />
    </section>
  );
}
