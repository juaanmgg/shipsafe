import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

export default function App() {
  const [todos, setTodos] = useState<{ id: number; title: string }[]>([]);
  useEffect(() => {
    supabase.from('todos').select('*').then(({ data }) => setTodos(data ?? []));
  }, []);
  return <ul>{todos.map((t) => <li key={t.id}>{t.title}</li>)}</ul>;
}
