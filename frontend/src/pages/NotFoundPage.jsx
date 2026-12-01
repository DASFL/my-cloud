import { Link } from 'react-router';

export default function NotFoundPage() {
  return <section className="panel"><p className="eyebrow">404</p><h1>Страница не найдена</h1><p>Проверьте адрес или вернитесь на главную.</p><Link to="/">На главную</Link></section>;
}
