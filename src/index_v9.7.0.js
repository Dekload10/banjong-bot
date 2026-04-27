/**
 * Banjong Kanban Pro v9.7.0 (Privacy & Authority Edition)
 * - My Tasks Filter (Focus Mode)
 * - Leader-only Archiving
 * - Owner-only Editing for Team Members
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
        const { results } = await env.BANJONG_DB.prepare("SELECT id, user_name as name, user_id, picture_url, task_detail, created_at, status, blockers FROM daily_tasks WHERE is_archived = 0 AND is_deleted = 0 ORDER BY created_at DESC").all();
        return new Response(JSON.stringify({ tasks: results || [], isLeader: userId === LEADER_ID, myUserId: userId }), { headers: corsHeaders });
      }
      
      if (url.pathname.endsWith("/api/update-status")) {
        const { taskId, newStatus } = await request.json();
        // Server-side check: Only Leader can archive
        if (newStatus === 'archived' && userId !== LEADER_ID) {
          return new Response(JSON.stringify({ error: "Only Leader can archive" }), { status: 403, headers: corsHeaders });
        }
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET status = ?, is_archived = ? WHERE id = ?").bind(newStatus === 'archived' ? 'done' : newStatus, newStatus === 'archived' ? 1 : 0, taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/add-task-web") || url.pathname.endsWith("/api/update-task-full")) {
        const { taskId, detail, blockers } = await request.json();
        if (taskId) {
          // Server-side check: Only Leader or Owner can edit
          const existing = await env.BANJONG_DB.prepare("SELECT user_id FROM daily_tasks WHERE id = ?").bind(taskId).first();
          if (userId !== LEADER_ID && existing.user_id !== userId) {
            return new Response(JSON.stringify({ error: "Access Denied" }), { status: 403, headers: corsHeaders });
          }
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ?, blockers = ? WHERE id = ?").bind(detail, blockers || null, taskId).run();
        } else {
          const user = await env.BANJONG_DB.prepare("SELECT user_name, picture_url FROM daily_tasks WHERE user_id = ? LIMIT 1").bind(userId).first();
          const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
          await env.BANJONG_DB.prepare("INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status, blockers) VALUES (?, ?, ?, ?, ?, ?, 'todo', ?)").bind(userId, user?.user_name || "Unknown", user?.picture_url || null, thaiNow.toISOString().split('T')[0], detail, new Date().toISOString(), blockers || null).run();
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
  return `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"><title>Banjong Pro</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@400;500;700&display=swap" rel="stylesheet"><style>
    :root { --primary: #FF007F; --primary-light: rgba(255, 0, 127, 0.12); --bg: #FDF9FB; --text: #1C1C1E; --sub: #8E8E93; --shadow: rgba(0,0,0,0.04); --note: #E8F5FF; --note-text: #007AFF; --my-task: #FFF9FA; }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { font-family: 'Kanit', sans-serif; background: var(--bg); margin: 0; color: var(--text); overflow-x: hidden; }
    .header { background: white; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; position: sticky; top: 0; z-index: 110; box-shadow: 0 1px 0 #FFECF3; }
    .header h1 { font-size: 16px; margin: 0; font-weight: 700; color: var(--primary); }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .filter-btn { font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 20px; border: 1.5px solid #F2F2F7; background: #F8F8F8; color: #AEAEB2; cursor: pointer; transition: 0.2s; }
    .filter-btn.active { border-color: var(--primary); background: var(--primary-light); color: var(--primary); }
    .avatar-main { width: 30px; height: 30px; border-radius: 9px; border: 1.5px solid var(--primary); object-fit: cover; }
    .tabs { display: flex; background: white; position: sticky; top: 55px; z-index: 100; padding: 4px 8px; gap: 4px; border-bottom: 1px solid #F2F2F7; }
    .tab { flex: 1; text-align: center; padding: 8px 0; font-size: 12px; font-weight: 700; color: #AEAEB2; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .tab.active { color: var(--primary); border-bottom: 2px solid var(--primary); }
    .badge { font-size: 10px; padding: 0px 7px; border-radius: 8px; background: #F2F2F7; color: #8E8E93; font-weight: 600; }
    .active .badge { background: var(--primary-light); color: var(--primary); }
    .user-group { background: white; margin: 8px 12px; border-radius: 14px; box-shadow: 0 3px 12px var(--shadow); overflow: hidden; }
    .user-header { display: flex; align-items: center; padding: 8px 12px; background: #FFF9FB; border-bottom: 0.5px solid #FFF0F6; font-size: 11px; font-weight: 700; color: var(--sub); }
    .user-pic { width: 18px; height: 18px; border-radius: 4px; margin-right: 8px; object-fit: cover; }
    .task-item { display: flex; align-items: center; padding: 10px 12px; border-bottom: 0.5px solid #FDF9FB; gap: 10px; }
    .task-item.is-me { background: var(--my-task); border-left: 3px solid var(--primary); }
    .task-body { flex: 1; min-width: 0; cursor: pointer; }
    .task-content { font-size: 14px; margin: 0; line-height: 1.35; color: var(--text); font-weight: 400; }
    .task-date { font-size: 10px; color: var(--sub); white-space: nowrap; margin-left: 8px; float: right; margin-top: 2px; font-weight: 500; }
    .task-note { background: var(--note); color: var(--note-text); font-size: 11px; padding: 6px 10px; border-radius: 8px; margin-top: 8px; display: block; white-space: pre-wrap; border-left: 3px solid var(--note-text); line-height: 1.4; }
    .btn-side { width: 36px; height: 36px; border-radius: 10px; background: #F8F8F8; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
    .fab-add { position: fixed; bottom: 25px; right: 20px; width: 54px; height: 54px; background: var(--primary); border-radius: 16px; display: flex; align-items: center; justify-content: center; border: none; box-shadow: 0 6px 18px rgba(255,0,127,0.3); z-index: 500; }
    #sheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.3); z-index: 1000; display: none; backdrop-filter: blur(2px); }
    #bottom-sheet { position: fixed; bottom: 0; left: 0; right: 0; background: white; border-radius: 20px 20px 0 0; padding: 20px 20px 35px; transform: translateY(100%); transition: 0.3s; z-index: 1001; }
    body.editing #bottom-sheet { transform: translateY(0); }
    .sheet-textarea { width: 100%; border: 1.5px solid #FFECF3; border-radius: 12px; padding: 12px; font-family: inherit; font-size: 16px; outline: none; background: #FAFAFA; }
  </style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body>
  <div class="header">
    <h1>บรรจง Pro</h1>
    <div class="header-actions">
      <div id="filter-all" class="filter-btn active" onclick="setFilter('all')">ทีม</div>
      <div id="filter-me" class="filter-btn" onclick="setFilter('me')">ฉัน</div>
      <img id="my-avatar" class="avatar-main" src="">
    </div>
  </div>
  <div class="tabs">
    <div class="tab" id="tab-todo" onclick="switchLane('todo')">TODO <span class="badge" id="b-todo">0</span></div>
    <div class="tab" id="tab-doing" onclick="switchLane('doing')">DOING <span class="badge" id="b-doing">0</span></div>
    <div class="tab" id="tab-done" onclick="switchLane('done')">DONE <span class="badge" id="b-done">0</span></div>
  </div>
  <div id="app-content"></div>
  <button class="fab-add" onclick="openAddSheet()"><svg viewBox="0 0 24 24" width="24" height="24" stroke="white" stroke-width="3" fill="none"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>
  <div id="sheet-bg" onclick="closeSheet()"></div>
  <div id="bottom-sheet">
    <h3 id="sheet-title" style="margin-top:0;font-size:17px;font-weight:700;">📝 แก้ไขงาน</h3>
    <p id="edit-info" style="font-size:11px;color:var(--sub);margin:-10px 0 15px;"></p>
    <textarea id="edit-text" class="sheet-textarea" style="height:80px;" placeholder="ระบุสิ่งที่ต้องทำ..."></textarea>
    <label style="font-size:12px;font-weight:700;color:var(--sub);margin:15px 0 6px;display:block;">Comment / บันทึกเพิ่มเติม</label>
    <textarea id="edit-blockers" class="sheet-textarea" style="height:70px;border-color:#E8F5FF;background:#F9FCFF;" placeholder="ใส่คอมเมนต์..."></textarea>
    <div style="display:flex; gap:10px; margin-top:20px;">
      <button id="btn-mic" style="width:48px;height:48px;border-radius:14px;background:var(--primary-light);color:var(--primary);border:none;display:flex;align-items:center;justify-content:center;" onclick="toggleMic()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line></svg></button>
      <button onclick="closeSheet()" style="flex:1; background:#F2F2F7; border:none; border-radius:12px; font-weight:700; color:#8E8E93;">ยกเลิก</button>
      <button id="save-btn" onclick="handleSave()" style="flex:2; background:var(--primary); color:white; border:none; border-radius:12px; font-weight:700;">บันทึก</button>
    </div>
  </div>
  <script>
    const API_URL = window.location.origin;
    let myUserId = ''; let tasksData = []; let currentLane = 'todo'; let currentFilter = 'all'; let isLeader = false;

    function formatTime(isoStr) {
      if(!isoStr) return '';
      const d = new Date(isoStr);
      return d.toLocaleDateString('th-TH', {day:'numeric', month:'short'}) + ' ' + d.toLocaleTimeString('th-TH', {hour:'2-digit', minute:'2-digit'});
    }

    async function loadData() {
      if(!myUserId) return;
      try {
        const res = await fetch(API_URL + '/api/team-tasks', { headers: { 'x-user-id': myUserId } });
        const data = await res.json();
        tasksData = data.tasks; isLeader = data.isLeader;
        render();
      } catch(e) { console.error(e); }
    }

    function setFilter(f) {
      currentFilter = f;
      document.getElementById('filter-all').classList.toggle('active', f === 'all');
      document.getElementById('filter-me').classList.toggle('active', f === 'me');
      render();
    }

    function render() {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + currentLane));
      
      const filteredForBadge = (currentFilter === 'me') ? tasksData.filter(t => t.user_id === myUserId) : tasksData;
      ['todo', 'doing', 'done'].forEach(s => {
        const badge = document.getElementById('b-'+s);
        if(badge) badge.innerText = filteredForBadge.filter(t => t.status === s).length;
      });

      let html = '';
      const laneTasks = filteredForBadge.filter(t => t.status === currentLane);
      
      if(laneTasks.length === 0) html = '<div style="text-align:center; padding:100px 20px; color:#AEAEB2; font-size:13px;">ไม่มีงานค้าง</div>';
      else {
        const grouped = {};
        laneTasks.forEach(t => { if(!grouped[t.user_id]) grouped[t.user_id] = {name:t.name, pic:t.picture_url, tasks:[]}; grouped[t.user_id].tasks.push(t); });
        Object.values(grouped).forEach(user => {
          html += '<div class="user-group"><div class="user-header"><img src="'+(user.pic || 'https://cdn-icons-png.flaticon.com/512/149/149071.png')+'" class="user-pic"><span>'+user.name+'</span></div>';
          user.tasks.forEach(t => {
            let btnHtml = '';
            const isMe = t.user_id === myUserId;
            if(currentLane === 'todo') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'doing\\')" style="color:var(--doing);">▶</div>';
            else if(currentLane === 'doing') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'done\\')" style="color:var(--done);">✔</div>';
            else if(currentLane === 'done' && isLeader) {
              btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'archived\\')" style="color:var(--primary);"><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg></div>';
            }
            let noteHtml = t.blockers ? '<div class="task-note">💬 ' + t.blockers + '</div>' : '';
            const canEdit = isLeader || isMe;
            html += '<div class="task-item '+(isMe?'is-me':'')+'"><div class="task-body" onclick="'+(canEdit ? 'openEdit('+t.id+')' : '')+'"><span class="task-date">'+formatTime(t.created_at)+'</span><p class="task-content">'+t.task_detail+'</p>'+noteHtml+'</div>'+btnHtml+'</div>';
          });
          html += '</div>';
        });
      }
      document.getElementById('app-content').innerHTML = html;
    }

    async function moveTask(id, next) {
      const res = await fetch(API_URL+'/api/update-status', {method:'POST', body:JSON.stringify({taskId:id, newStatus:next}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}});
      if(res.ok) { if(next !== 'archived') currentLane = next; await loadData(); }
      else { alert('คุณไม่มีสิทธิ์ทำรายการนี้ครับ'); }
    }

    function switchLane(lane) { currentLane = lane; render(); }
    function openAddSheet() { 
      currentEditId = null; 
      document.getElementById('sheet-title').innerText = '📝 จดงานใหม่';
      document.getElementById('edit-info').innerText = 'ระบุรายละเอียดงานที่คุณต้องการเพิ่ม';
      document.getElementById('edit-text').value = ''; 
      document.getElementById('edit-blockers').value = ''; 
      document.body.classList.add('editing'); 
      document.getElementById('sheet-bg').style.display='block'; 
    }
    function openEdit(id) { 
      const t = tasksData.find(x => x.id === id); if(!t) return;
      currentEditId = id; 
      document.getElementById('sheet-title').innerText = '📝 แก้ไขงาน';
      document.getElementById('edit-info').innerText = 'งานของ: ' + t.name;
      document.getElementById('edit-text').value = t.task_detail; 
      document.getElementById('edit-blockers').value = t.blockers || ''; 
      document.body.classList.add('editing'); 
      document.getElementById('sheet-bg').style.display='block'; 
    }
    function closeSheet() { document.body.classList.remove('editing'); document.getElementById('sheet-bg').style.display='none'; }

    async function handleSave() {
      const detail = document.getElementById('edit-text').value.trim(); const blockers = document.getElementById('edit-blockers').value.trim(); if(!detail) return;
      const res = await fetch(API_URL + (currentEditId ? '/api/update-task-full' : '/api/add-task-web'), { method:'POST', body:JSON.stringify({taskId:currentEditId, detail, blockers}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}});
      if(res.ok) { closeSheet(); await loadData(); }
      else { alert('ไม่สามารถบันทึกได้ครับ (อาจเป็นงานของคนอื่น)'); }
    }

    function toggleMic() {
      const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)(); rec.lang = 'th-TH';
      rec.onstart = () => document.getElementById('btn-mic').classList.add('listening');
      rec.onresult = (e) => { const t = e.results[0][0].transcript; if(t) document.getElementById('edit-text').value += t; };
      rec.onend = () => document.getElementById('btn-mic').classList.remove('listening');
      rec.start();
    }

    liff.init({ liffId: "2009873087-2DE5mtCi" }).then(async () => {
      if (!liff.isLoggedIn()) { liff.login(); return; }
      const p = await liff.getProfile(); myUserId = p.userId;
      document.getElementById('my-avatar').src = p.pictureUrl;
      await loadData();
    }).catch(err => console.error(err));
  </script></body></html>`;
}
