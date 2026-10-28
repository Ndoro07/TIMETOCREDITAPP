'use strict';

// Small, read-only workspace helpers. No database access or new API endpoints.
const workspaceEnhancements = (() => {
  const stepsByRole = Object.freeze({
    Admin: [
      ['Manage your library members', 'Review or register members at your assigned library. Changes to other libraries are not permitted.', 'users'],
      ['Maintain library information', 'Keep your library contact details and approved shared reference data organized.', 'library'],
      ['Monitor learning services', 'Review services, requests and sessions without changing participant attendance or credits.', 'services'],
      ['Review your library report', 'Check the existing library-scoped figures and export the official report when needed.', 'reports'],
    ],
    Operator: [
      ['Review offered services', 'Approve or reject eligible service offers belonging to your assigned library.', 'services'],
      ['Monitor learning requests', 'Check requests and their status. Volunteers decide on eligible requests for their own services.', 'requests'],
      ['Complete and verify sessions', 'Complete eligible sessions, then confirm each learner as Present or Absent. A meeting link is not proof of attendance.', 'sessions'],
      ['Process verified credits', 'Use the four-step wizard. Review all amounts before confirming; credits must not move during a preview.', 'process-transactions'],
      ['Check posted transactions', 'Review the library transaction history and existing audit records.', 'transactions'],
    ],
    Volunteer: [
      ['Offer educational services', 'Offer skills only at libraries where you are registered and await Librarian approval.', 'offer-service'],
      ['Respond to requests', 'Approve or reject eligible requests for your own approved services.', 'requests'],
      ['Arrange a session', 'Use the scheduling tools when the verified session-writing workflow is available.', 'schedule-session'],
      ['Check your credits', 'Balances are separate for each registered library. Earnings arise only from completed and verified sessions.', 'credits'],
    ],
    'Library User': [
      ['Browse approved services', 'Find learning support offered in your registered libraries.', 'services'],
      ['Request a service', 'Send your reason for help and track the Volunteer response. Submitting a request never deducts credits.', 'requests'],
      ['View eligible sessions', 'Join only when a verified link and session time are available. Joining alone does not confirm attendance.', 'sessions'],
      ['View your library balances', 'Time credits are tracked separately at each library and change only after a verified settlement.', 'credits'],
    ],
  });

  const statusGuides = Object.freeze({
    services: [
      ['Pending / Awaiting Response', 'The service is waiting for a Librarian decision.'],
      ['Approved', 'The service has been approved. Only eligible approved offers are shown to Library Users.'],
      ['Rejected', 'The service has not been approved for requests.'],
    ],
    requests: [
      ['Pending / Awaiting Response', 'The Volunteer has not made a final decision.'],
      ['Approved / Awaiting Scheduled Session', 'The request was accepted; this does not mean a session has already been scheduled.'],
      ['Rejected', 'The request was declined. It does not deduct time credits.'],
    ],
    sessions: [
      ['Scheduled', 'A session has been planned; check its recorded date, time and eligibility.'],
      ['Completed', 'A session status was completed. This alone does not confirm who attended or move credits.'],
      ['Attendance / Settlement', 'The Librarian must explicitly confirm attendance and process eligible credits separately.'],
    ],
    transactions: [
      ['Earned', 'A verified transaction credited the eligible Volunteer account.'],
      ['Spent', 'A verified transaction debited the eligible learner account.'],
      ['No transactions', 'An empty history does not prove a session was attended or that credits were processed.'],
    ],
  });

  const exportablePages = new Set(['services', 'requests', 'sessions', 'transactions', 'credits', 'balances']);

  // Prefix spreadsheet formula-like cells to prevent CSV injection in Excel/Sheets.
  function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g,'""') + '"';
  }
  function buildCsv(headers, rows) {
    return [headers.map(csvCell).join(','), ...rows.map(row => row.map(csvCell).join(','))].join('\r\n') + '\r\n';
  }

  function item(tag, value, className) {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    if (className) el.className = className;
    return el;
  }

  function openHelp(identity, pages) {
    const body = document.querySelector('#workspace-help-body');
    const dialog = document.querySelector('#workspace-help-dialog');
    body.replaceChildren();
    const role = identity.role === 'Operator' ? 'Librarian' : identity.role;
    body.append(item('p', 'A quick guide for your ' + role + ' workspace.', 'workspace-help-lead'));

    const steps = item('ol', undefined, 'workspace-help-steps');
    for (const [heading, explanation, target] of (stepsByRole[identity.role] || [])) {
      if (!Object.hasOwn(pages,target)) continue;
      const step = item('li',undefined,'workspace-help-step');
      step.append(item('h3',heading),item('p',explanation));
      const link=item('a','Open ' + pages[target].title,'workspace-help-link');
      link.href='#'+target;
      link.addEventListener('click',()=>dialog.close());
      step.append(link);steps.append(step);
    }
    body.append(steps);
    const safety = item('section',undefined,'workspace-help-safety');
    safety.append(item('h3','Important credit and library rules'),
      item('p','You can only access records permitted for your authenticated role and library memberships. Service approval, request approval, session completion, attendance confirmation and credit settlement are separate steps.'));
    body.append(safety);
    dialog.showModal();
  }

  function installHelp(identity, pages) {
    const button = document.querySelector('#workspace-help-button');
    const dialog = document.querySelector('#workspace-help-dialog');
    const close = document.querySelector('#workspace-help-close');
    if (!button || !dialog || !close || !identity) return;
    button.disabled=false;
    button.addEventListener('click',()=>openHelp(identity,pages));
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{document.querySelector('#workspace-help-body').replaceChildren();button.focus();});
  }

  function appendStatusGuide(box, resource) {
    if (!Object.hasOwn(statusGuides,resource))return;
    const details=item('details',undefined,'workspace-status-guide');
    details.append(item('summary','Understanding the statuses'));
    const list=item('dl');
    for(const [name,meaning] of statusGuides[resource]) {
      const entry=item('div',undefined,'workspace-status-guide-row');
      entry.append(item('dt',name),item('dd',meaning));
      list.append(entry);
    }
    details.append(list);
    box.append(details);
  }

  function appendPageExport(box,{page,rows,columns,displayField,columnLabel,role,pageNumber}) {
    if(!exportablePages.has(page) || !Array.isArray(rows) || rows.length===0 || !Array.isArray(columns) || columns.length===0) return;
    const toolbar=item('div',undefined,'workspace-list-tools');
    const button=item('button','Export current page CSV','secondary workspace-export-button');
    button.type='button';
    button.title='Download only the records displayed on this page, using your existing library access and filters';
    button.addEventListener('click',()=>{
      // Use only fields already displayed in this authorized list. Never export raw API objects or internal IDs.
      const headings=columns.map(columnLabel);
      const cells=rows.map(row=>columns.map(key=>displayField(row,key)));
      const csv='\uFEFF'+buildCsv(headings,cells);
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
      const link=item('a');
      const safeRole=String(role||'workspace').toLowerCase().replace(/[^a-z0-9-]+/g,'-');
      link.href=url;
      link.download='library-learning-'+safeRole+'-'+page+'-page-'+Number(pageNumber||1)+'.csv';
      link.hidden=true;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1500);
    });
    toolbar.append(button,item('span','Includes only this visible page; filters and library access still apply.','workspace-list-tools-note'));
    box.append(toolbar);
  }

  return { installHelp, appendStatusGuide, appendPageExport, csvCell, buildCsv };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = workspaceEnhancements;
