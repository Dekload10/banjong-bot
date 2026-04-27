/**
 * Banjong Kanban Pro v9.8.1 (Hotfix: Avatar Size & Layout)
 */

const LEADER_ID = "Uf647eaa34a165c9b2d8c8d6a3ab81b9b";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,x-user-id",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") return new Response("OK", { headers: corsHeaders });

    if (request.method === "POST" && (url.pathname === "/" || url.pathname === "")) {
      try {
        const body = await request.json();
        if (body.events) {
          for (const event of body.events) {
            if (event.type === "message" && event.message.type === "text") {
              const userId = event.source.userId;
              const text = event.message.text.trim();
              const isAuth = await env.BANJONG_DB.prepare("SELECT user_id FROM authorized_users WHERE user_id = ?").bind(userId).first();
              if (isAuth && (text.startsWith("จด") || text.startsWith("แจ้ง"))) {
                let detail = text.replace(/^จด:|^จด |^แจ้ง:|^แจ้ง /, "").trim();
                const profileRes = await fetch("https://api.line.me/v2/bot/profile/" + userId, { headers: { "Authorization": "Bearer " + env.LINE_CHANNEL_ACCESS_TOKEN } });
                const profile = profileRes.ok ? await profileRes.json() : { displayName: "Unknown" };
                const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
                await env.BANJONG_DB.prepare("INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status) VALUES (?, ?, ?, ?, ?, ?, 'todo')").bind(userId, profile.displayName, profile.pictureUrl || null, thaiNow.toISOString().split('T')[0], detail, new Date().toISOString()).run();
              }
            }
          }
        }
        return new Response("OK", { status: 200 });
      } catch (e) { return new Response(e.message, { status: 500 }); }
    }

    if (url.pathname.includes("/dashboard") || url.pathname === "/" || url.pathname === "") {
      return new Response(generateDashboardHtml(), { headers: { "Content-Type": "text/html;charset=UTF-8" } });
    }

    try {
      const userId = request.headers.get("x-user-id");
      if (!userId) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      if (url.pathname.endsWith("/api/team-tasks")) {
        const { results: tasks } = await env.BANJONG_DB.prepare(`
          SELECT t.*, t.user_name as name, p.name as project_name, p.color as project_color 
          FROM daily_tasks t 
          LEFT JOIN projects p ON t.project_id = p.id 
          WHERE t.is_archived = 0 AND t.is_deleted = 0 
          ORDER BY t.created_at DESC
        `).all();
        const { results: projects } = await env.BANJONG_DB.prepare("SELECT * FROM projects ORDER BY name").all();
        const { results: team } = await env.BANJONG_DB.prepare("SELECT user_id, user_name FROM authorized_users").all();
        return new Response(JSON.stringify({ tasks, projects, team, isLeader: userId === LEADER_ID, myUserId: userId }), { headers: corsHeaders });
      }
      
      if (url.pathname.endsWith("/api/update-status")) {
        const { taskId, newStatus } = await request.json();
        if (newStatus === 'archived' && userId !== LEADER_ID) return new Response("Forbidden", { status: 403 });
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET status = ?, is_archived = ? WHERE id = ?").bind(newStatus === 'archived' ? 'done' : newStatus, newStatus === 'archived' ? 1 : 0, taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/add-task-web") || url.pathname.endsWith("/api/update-task-full")) {
        const { taskId, detail, blockers, project_id, assignee_id } = await request.json();
        if (taskId) {
          const existing = await env.BANJONG_DB.prepare("SELECT user_id FROM daily_tasks WHERE id = ?").bind(taskId).first();
          if (userId !== LEADER_ID && existing.user_id !== userId) return new Response("Forbidden", { status: 403 });
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ?, blockers = ?, project_id = ? WHERE id = ?").bind(detail, blockers || null, project_id || null, taskId).run();
        } else {
          const targetUserId = (userId === LEADER_ID && assignee_id) ? assignee_id : userId;
          const userRes = await env.BANJONG_DB.prepare("SELECT user_name, picture_url FROM daily_tasks WHERE user_id = ? LIMIT 1").bind(targetUserId).first();
          const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
          await env.BANJONG_DB.prepare(`
            INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status, blockers, project_id) 
            VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?)
          `).bind(targetUserId, userRes?.user_name || "New User", userRes?.picture_url || null, thaiNow.toISOString().split('T')[0], detail, new Date().toISOString(), blockers || null, project_id || null).run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
    }
    return new Response("Not Found", { status: 404 });
  }
};

function generateDashboardHtml() {
  return `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"><title>Banjong Pro</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@400;500;600;700&display=swap" rel="stylesheet"><style>
    :root { --primary: #FF007F; --primary-light: rgba(255, 0, 127, 0.1); --bg: #FDF9FB; --text: #1C1C1E; --sub: #8E8E93; --shadow: 0 4px 15px rgba(0,0,0,0.05); }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { font-family: 'Kanit', sans-serif; background: var(--bg); margin: 0; color: var(--text); overflow-x: hidden; }
    .header { background: white; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; position: sticky; top: 0; z-index: 110; border-bottom: 1px solid #FFECF3; }
    .header h1 { font-size: 16px; margin: 0; font-weight: 700; color: var(--primary); }
    .header-actions { display: flex; align-items: center; gap: 8px; }
    .filter-pill { font-size: 11px; font-weight: 700; padding: 5px 10px; border-radius: 20px; border: 1.5px solid #F2F2F7; background: #F8F8F8; color: #AEAEB2; cursor: pointer; }
    .filter-pill.active { border-color: var(--primary); background: var(--primary-light); color: var(--primary); }
    .avatar-main { width: 32px; height: 32px; min-width: 32px; max-width: 32px; border-radius: 9px; border: 1.5px solid var(--primary); object-fit: cover; }
    .project-track { background: white; padding: 10px 15px; display: flex; gap: 10px; overflow-x: auto; border-bottom: 1px solid #F2F2F7; }
    .project-mini { min-width: 100px; background: #FFF9FA; padding: 8px; border-radius: 10px; border: 1px solid #FFECF3; flex-shrink: 0; }
    .pj-name { font-size: 10px; font-weight: 700; color: var(--sub); display: block; }
    .pj-bar-bg { height: 4px; background: #EEE; border-radius: 2px; overflow: hidden; margin-top: 4px; }
    .pj-bar-fill { height: 100%; transition: 0.5s; }
    .pj-percent { font-size: 11px; font-weight: 700; }
    .tabs { display: flex; background: white; position: sticky; top: 52px; z-index: 100; border-bottom: 1px solid #F2F2F7; padding: 0 10px; }
    .tab { flex: 1; text-align: center; padding: 12px 0; font-size: 12px; font-weight: 700; color: #AEAEB2; cursor: pointer; position: relative; display: flex; align-items: center; justify-content: center; gap: 5px; }
    .tab.active { color: var(--primary); }
    .tab.active::after { content: ''; position: absolute; bottom: 0; left: 20%; right: 20%; height: 3px; background: var(--primary); border-radius: 10px; }
    .badge { font-size: 9px; padding: 1px 6px; border-radius: 8px; background: #F2F2F7; color: #8E8E93; }
    .active .badge { background: var(--primary-light); color: var(--primary); }
    .user-group { background: white; margin: 8px 12px; border-radius: 14px; box-shadow: var(--shadow); overflow: hidden; }
    .user-header { display: flex; align-items: center; padding: 8px 12px; background: #FFF9FB; border-bottom: 1px solid #FFF0F6; font-size: 11px; font-weight: 700; }
    .user-pic { width: 18px; height: 18px; min-width: 18px; border-radius: 4px; margin-right: 8px; object-fit: cover; }
    .task-item { display: flex; align-items: center; padding: 10px 12px; border-bottom: 0.5px solid #FDF9FB; gap: 10px; }
    .task-item.is-me { border-left: 3px solid var(--primary); }
    .task-body { flex: 1; min-width: 0; cursor: pointer; }
    .pj-tag { font-size: 9px; font-weight: 700; color: white; padding: 1px 5px; border-radius: 4px; margin-bottom: 3px; display: inline-block; }
    .task-content { font-size: 14px; margin: 0; line-height: 1.35; }
    .task-date { font-size: 9px; color: var(--sub); float: right; }
    .task-note { background: #E8F5FF; color: #007AFF; font-size: 11px; padding: 5px 8px; border-radius: 6px; margin-top: 6px; white-space: pre-wrap; border-left: 3px solid #007AFF; }
    .btn-side { width: 36px; height: 36px; border-radius: 10px; background: #F8F8F8; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
    #sheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.3); z-index: 1000; display: none; backdrop-filter: blur(2px); }
    #bottom-sheet { position: fixed; bottom: 0; left: 0; right: 0; background: white; border-radius: 20px 20px 0 0; padding: 20px 20px 35px; transform: translateY(100%); transition: 0.3s; z-index: 1001; max-height: 90vh; overflow-y: auto; }
    body.editing #bottom-sheet { transform: translateY(0); }
    .input-box { width: 100%; border: 1.5px solid #F2F2F7; border-radius: 12px; padding: 10px; font-family: inherit; font-size: 15px; outline: none; background: #FAFAFA; }
    .fab-add { position: fixed; bottom: 20px; right: 15px; width: 52px; height: 52px; background: var(--primary); border-radius: 16px; display: flex; align-items: center; justify-content: center; border: none; box-shadow: 0 6px 15px rgba(255,0,127,0.3); z-index: 500; }
  </style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body>
  <div class="header"><h1>บรรจง Pro</h1><div class="header-actions"><div id="filter-all" class="filter-pill active" onclick="setFilter('all')">ทีม</div><div id="filter-me" class="filter-pill" onclick="setFilter('me')">ฉัน</div><img id="my-avatar" class="avatar-main" src="https://cdn-icons-png.flaticon.com/512/149/149071.png"></div></div>
  <div id="project-dashboard" class="project-track"></div>
  <div class="tabs"><div class="tab" id="tab-todo" onclick="switchLane('todo')">TODO <span class="badge" id="b-todo">0</span></div><div class="tab" id="tab-doing" onclick="switchLane('doing')">DOING <span class="badge" id="b-doing">0</span></div><div class="tab" id="tab-done" onclick="switchLane('done')">DONE <span class="badge" id="b-done">0</span></div></div>
  <div id="app-content"></div>
  <button class="fab-add" onclick="openAddSheet()"><svg viewBox="0 0 24 24" width="24" height="24" stroke="white" stroke-width="3.5" fill="none"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>
  <div id="sheet-bg" onclick="closeSheet()"></div>
  <div id="bottom-sheet">
    <h3 style="margin-top:0;">จัดการงาน</h3><label style="font-size:12px;font-weight:700;color:var(--sub);">รายละเอียด</label><textarea id="edit-text" class="input-box" style="height:70px;"></textarea>
    <div style="display:flex; gap:10px;"><div style="flex:1;"><label style="font-size:12px;font-weight:700;color:var(--sub);">โปรเจกต์</label><select id="edit-project" class="input-box"></select></div><div id="assignee-area" style="flex:1; display:none;"><label style="font-size:12px;font-weight:700;color:var(--sub);">มอบหมายให้</label><select id="edit-assignee" class="input-box"></select></div></div>
    <label style="font-size:12px;font-weight:700;color:var(--sub);margin-top:10px;display:block;">Comment / หมายเหตุ</label><textarea id="edit-blockers" class="input-box" style="height:60px;border-color:#E8F5FF;"></textarea>
    <div style="display:flex; gap:10px; margin-top:20px;"><button id="btn-mic" style="width:48px;height:48px;border-radius:14px;background:var(--primary-light);color:var(--primary);border:none;display:flex;align-items:center;justify-content:center;" onclick="toggleMic()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line></svg></button><button onclick="closeSheet()" style="flex:1; background:#F2F2F7; border:none; border-radius:12px; font-weight:700; color:#8E8E93;">ยกเลิก</button><button onclick="handleSave()" style="flex:2; background:var(--primary); color:white; border:none; border-radius:12px; font-weight:700;">บันทึก</button></div>
  </div>
  <script>
    const API_URL = window.location.origin;
    let myUserId = ''; let tasksData = []; let projects = []; let team = []; let currentLane = 'todo'; let currentFilter = 'all'; let isLeader = false; let currentEditId = null;
    function formatTime(isoStr) { if(!isoStr) return ''; const d = new Date(isoStr); return d.toLocaleDateString('th-TH', {day:'numeric', month:'short'}) + ' ' + d.toLocaleTimeString('th-TH', {hour:'2-digit', minute:'2-digit'}); }
    async function loadData() {
      if(!myUserId) return;
      try {
        const res = await fetch(API_URL + '/api/team-tasks', { headers: { 'x-user-id': myUserId } });
        const data = await res.json();
        tasksData = data.tasks; projects = data.projects; team = data.team; isLeader = data.isLeader;
        render(); updateProjectStats(); setupFormOptions();
      } catch(e) { console.error(e); }
    }
    function setupFormOptions() {
      let pjHtml = '<option value="">- งานทั่วไป -</option>';
      projects.forEach(p => pjHtml += '<option value="'+p.id+'">'+p.name+'</option>');
      document.getElementById('edit-project').innerHTML = pjHtml;
      if(isLeader) {
        document.getElementById('assignee-area').style.display = 'block';
        let tmHtml = '<option value="">- จดเอง -</option>';
        team.forEach(m => tmHtml += '<option value="'+m.user_id+'">'+m.user_name+'</option>');
        document.getElementById('edit-assignee').innerHTML = tmHtml;
      }
    }
    function updateProjectStats() {
      let html = '';
      projects.forEach(p => {
        const pTasks = tasksData.filter(t => t.project_id === p.id);
        if(pTasks.length > 0) {
          const done = pTasks.filter(t => t.status === 'done').length;
          const pct = Math.round((done / pTasks.length) * 100);
          html += '<div class="project-mini"><span class="pj-name" style="color:'+(p.color||'var(--primary)')+'">'+p.name+'</span><div style="display:flex; justify-content:space-between; align-items:center;"><span class="pj-percent">'+pct+'%</span><small style="font-size:8px;color:var(--sub);">'+done+'/'+pTasks.length+'</small></div><div class="pj-bar-bg"><div class="pj-bar-fill" style="width:'+pct+'%; background:'+(p.color || 'var(--primary)')+';"></div></div></div>';
        }
      });
      document.getElementById('project-dashboard').innerHTML = html || '<div style="font-size:11px;color:var(--sub);padding:5px;">ยังไม่มีงานโปรเจกต์</div>';
    }
    function setFilter(f) { currentFilter = f; document.getElementById('filter-all').classList.toggle('active', f === 'all'); document.getElementById('filter-me').classList.toggle('active', f === 'me'); render(); }
    function switchLane(lane) { currentLane = lane; render(); }
    function render() {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + currentLane));
      const forBadge = (currentFilter === 'me') ? tasksData.filter(t => t.user_id === myUserId) : tasksData;
      ['todo', 'doing', 'done'].forEach(s => { const b = document.getElementById('b-'+s); if(b) b.innerText = forBadge.filter(t => t.status === s).length; });
      let html = '';
      const laneTasks = forBadge.filter(t => t.status === currentLane);
      if(laneTasks.length === 0) html = '<div style="text-align:center; padding:100px 20px; color:#AEAEB2; font-size:13px;">ไม่มีงานค้าง</div>';
      else {
        const grouped = {};
        laneTasks.forEach(t => { if(!grouped[t.user_id]) grouped[t.user_id] = {name:t.name, pic:t.picture_url, tasks:[]}; grouped[t.user_id].tasks.push(t); });
        Object.values(grouped).forEach(user => {
          html += '<div class="user-group"><div class="user-header"><img src="'+(user.pic || 'https://cdn-icons-png.flaticon.com/512/149/149071.png')+'" class="user-pic"><span>'+user.name+'</span></div>';
          user.tasks.forEach(t => {
            const isMe = t.user_id === myUserId;
            let btnHtml = '';
            if(currentLane === 'todo') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'doing\\')" style="color:#007AFF;">▶</div>';
            else if(currentLane === 'doing') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'done\\')" style="color:#28CD41;">✔</div>';
            else if(currentLane === 'done' && isLeader) btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'archived\\')" style="color:var(--primary);"><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg></div>';
            let pjTag = t.project_name ? '<span class="pj-tag" style="background:'+(t.project_color || 'var(--primary)')+';">'+t.project_name+'</span> ' : '';
            let noteHtml = t.blockers ? '<div class="task-note">💬 ' + t.blockers + '</div>' : '';
            html += '<div class="task-item '+(isMe?'is-me':'')+'"><div class="task-body" onclick="'+((isLeader||isMe)?'openEdit('+t.id+')':'')+'"><span class="task-date">'+formatTime(t.created_at)+'</span>'+pjTag+'<p class="task-content">'+t.task_detail+'</p>'+noteHtml+'</div>'+btnHtml+'</div>';
          });
          html += '</div>';
        });
      }
      document.getElementById('app-content').innerHTML = html;
    }
    async function moveTask(id, next) { const res = await fetch(API_URL+'/api/update-status', {method:'POST', body:JSON.stringify({taskId:id, newStatus:next}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}}); if(res.ok) { if(next !== 'archived') currentLane = next; await loadData(); } }
    function openAddSheet() { currentEditId = null; document.getElementById('edit-text').value = ''; document.getElementById('edit-blockers').value = ''; document.getElementById('edit-project').value = ''; if(isLeader) document.getElementById('edit-assignee').value = ''; document.body.classList.add('editing'); document.getElementById('sheet-bg').style.display='block'; }
    function openEdit(id) { const t = tasksData.find(x => x.id === id); if(!t) return; currentEditId = id; document.getElementById('edit-text').value = t.task_detail; document.getElementById('edit-blockers').value = t.blockers || ''; document.getElementById('edit-project').value = t.project_id || ''; document.body.classList.add('editing'); document.getElementById('sheet-bg').style.display='block'; }
    function closeSheet() { document.body.classList.remove('editing'); document.getElementById('sheet-bg').style.display='none'; }
    async function handleSave() {
      const detail = document.getElementById('edit-text').value.trim(); const blockers = document.getElementById('edit-blockers').value.trim(); const project_id = document.getElementById('edit-project').value; const assignee_id = isLeader ? document.getElementById('edit-assignee').value : null; if(!detail) return;
      const res = await fetch(API_URL + (currentEditId ? '/api/update-task-full' : '/api/add-task-web'), { method:'POST', body:JSON.stringify({taskId:currentEditId, detail, blockers, project_id, assignee_id}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}});
      if(res.ok) { closeSheet(); await loadData(); }
    }
    function toggleMic() { const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)(); rec.lang = 'th-TH'; rec.onstart = () => document.getElementById('btn-mic').style.background = 'var(--primary)'; rec.onresult = (e) => { const t = e.results[0][0].transcript; if(t) document.getElementById('edit-text').value += t; }; rec.onend = () => document.getElementById('btn-mic').style.background = 'var(--primary-light)'; rec.start(); }
    liff.init({ liffId: "2009873087-2DE5mtCi" }).then(async () => { if (!liff.isLoggedIn()) { liff.login(); return; } const p = await liff.getProfile(); myUserId = p.userId; document.getElementById('my-avatar').src = p.pictureUrl; await loadData(); }).catch(err => console.error(err));
  </script></body></html>`;
}
