// Готовый блок заявок, который подключается кнопкой «Создать форму заявки» в секции «Форма».
/** Готовый блок заявок для секции «Форма»: имя, телефон, e-mail, сообщение; статусы для работы с заявкой. */
export const LEADS_SPEC = {
  format: 1,
  id: "leads",
  title: "Заявки с сайта",
  version: "1.0.0",
  description: "Заявки из формы на сайте. Приходят со статусом «Новая» и на сайте не видны.",
  item: { name: "Заявка", plural: "Заявки" },
  fields: [
    { key: "name", label: "Имя", type: "text", required: true },
    { key: "phone", label: "Телефон", type: "phone", required: true, public: false },
    { key: "email", label: "E-mail", type: "email", public: false },
    { key: "message", label: "Сообщение", type: "textarea", public: false },
    { key: "note", label: "Заметка для себя", type: "textarea", public: false },
  ],
  title_field: "name",
  statuses: [
    { key: "new", label: "Новая", color: "blue" },
    { key: "work", label: "В работе", color: "yellow" },
    { key: "done", label: "Готово", color: "green" },
    { key: "rejected", label: "Отказ", color: "gray" },
  ],
  form: {
    title: "Оставить заявку",
    fields: ["name", "phone", "email", "message"],
    button: "Отправить",
    success: "Спасибо! Мы свяжемся с вами в ближайшее время.",
    consent: "Согласен на обработку моих данных для ответа на заявку",
  },
};

