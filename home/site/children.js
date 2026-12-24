// A starter's page is static; what was made from it comes from the Worker.
(async () => {
  const section = document.querySelector('[data-children]');
  if (!section) return;
  try {
    const res = await fetch(`/api/children?of=${encodeURIComponent(section.dataset.children)}`);
    if (!res.ok) return;
    const { children } = await res.json();
    if (!children.length) return;
    const list = section.querySelector('.family');
    for (const c of children) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `/i/${c.id}`;
      const id = document.createElement('span');
      id.className = 'mono';
      id.textContent = c.id;
      const by = document.createElement('span');
      by.className = 'muted';
      by.textContent = `by ${c.handle}`;
      a.append(id, ` ${c.name} `, by);
      li.append(a);
      list.append(li);
    }
    section.hidden = false;
  } catch { /* the list just stays hidden */ }
})();
