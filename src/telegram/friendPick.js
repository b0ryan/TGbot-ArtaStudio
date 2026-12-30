/** request_user в шаге «С подругой» (Bot API). */
export const FRIEND_PICK_REQUEST_ID = 1;

export function friendPickReplyRows() {
  return [
    [{
      text: 'Выбрать пользователя',
      request_user: {
        request_id: FRIEND_PICK_REQUEST_ID,
        user_is_bot: false,
      },
    }],
    ['Назад', 'В меню'],
  ];
}