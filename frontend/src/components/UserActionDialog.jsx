import ModalDialog from './ModalDialog.jsx';

export default function UserActionDialog({ user, deleting, self, pending, error, onClose, onConfirm }) {
  const title = deleting ? 'Удалить пользователя?' : user.is_staff
    ? 'Снять права администратора?' : 'Назначить администратором?';
  const confirmLabel = deleting ? 'Удалить' : user.is_staff ? 'Снять права' : 'Назначить';

  return <ModalDialog title={title} busy={pending} onClose={onClose}>
    <form aria-busy={pending} onSubmit={event => { event.preventDefault(); onConfirm(); }}>
      <p className="user-identity"><strong>{user.username}</strong> · {user.full_name}</p>
      {deleting ? <p>Все данные и файлы пользователя будут удалены. Отменить удаление нельзя.</p>
        : self ? <p>Вы потеряете доступ к администрированию и перейдёте к своим файлам.</p>
        : user.is_staff ? <p>Пользователь потеряет доступ к управлению аккаунтами и чужими файлами.</p>
        : <p>Пользователь сможет менять права, удалять аккаунты и управлять файлами других пользователей.</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={pending} onClick={onClose}>Отмена</button>
        <button type="submit" className={deleting ? 'danger-button' : undefined} disabled={pending}>
          {pending ? 'Выполняем…' : confirmLabel}
        </button>
      </div>
    </form>
  </ModalDialog>;
}
