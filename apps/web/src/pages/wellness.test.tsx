import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { originalCardio, wellnessDate } from '@ht/shared/wellness';
import { CardioPage } from './cardio';
import { NutritionPage } from './nutrition';
import { api } from '../services/api';
vi.mock('../services/api', () => ({ api: vi.fn() }));
const request = vi.mocked(api);
function show(page: React.ReactNode, path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => {
  vi.useRealTimers();
  request.mockReset();
});

test('inicia, pausa, continua após nova etapa e salva duração efetiva', async () => {
  const row = {
    id: 'example',
    workoutId: null,
    date: wellnessDate(),
    status: 'pending',
    plan: originalCardio,
    actual: null,
  };
  request.mockResolvedValue({
    protocols: [],
    sessions: [row],
    defaultPlan: originalCardio,
    weeklySeconds: 0,
    weeklyCount: 0,
  });
  show(<CardioPage />, '/cardio?sessao=example');
  const start = await screen.findByRole('button', {
    name: /^Iniciar$/,
  });
  vi.useFakeTimers();
  fireEvent.click(start);
  act(() => {
    vi.setSystemTime(Date.now() + 310000);
    vi.advanceTimersByTime(250);
  });
  expect(screen.getByText(/Etapa 2 de 9/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  let elapsed = screen.getByRole('progressbar').getAttribute('value');
  act(() => {
    vi.setSystemTime(Date.now() + 65000);
  });
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', elapsed);
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  act(() => {
    vi.setSystemTime(Date.now() + 120000);
    vi.advanceTimersByTime(250);
  });
  expect(screen.getByText(/Etapa 3 de 9/)).toBeInTheDocument();
  elapsed = screen.getByRole('progressbar').getAttribute('value');
  fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
  expect(screen.getByLabelText('Duração (segundos)')).toHaveValue(
    Number(elapsed),
  );
  vi.useRealTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar sessão' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/cardio/sessions/example',
      'PATCH',
      expect.objectContaining({
        status: 'completed',
        actual: expect.objectContaining({ seconds: Number(elapsed) }),
      }),
    ),
  );
});

test('hidratação mostra a meta pessoal e permite corrigir um registro', async () => {
  const date = wellnessDate();
  let ml = 250;
  request.mockImplementation(async (path, method, body) => {
    if (method === 'PATCH') ml = (body as { ml: number }).ml;
    return path === '/wellness/settings'
      ? { goals: { water: 500 } }
      : { meals: [], water: [{ id: 'water', date, ml }] };
  });
  show(<NutritionPage hydration />, '/hidratacao');
  await screen.findByText(/50% da meta pessoal/);
  fireEvent.click(screen.getByRole('button', { name: /^Editar$/ }));
  fireEvent.change(screen.getByLabelText('Corrigir registro (ml)'), {
    target: { value: '350' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar correção' }));
  await screen.findByText(/70% da meta pessoal/);
  expect(request).toHaveBeenCalledWith('/water/water', 'PATCH', {
    date,
    ml: 350,
  });
});
