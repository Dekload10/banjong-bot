/**
 * Banjong Kanban Pro v9.9.5 (Full Lifecycle Assignment)
 * - Support re-assigning tasks during edit (Leader Only)
 * - Fixed post-edit sync for assignee changes
 */

const LEADER_ID = "Uf647eaa34a165c9b2d8c8d6a3ab81b9b";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS,DELETE",
      "Access-Control-Allow-Headers": "Content-Type,x-user-id",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") return new Response("OK", { headers: corsHeaders });

    // API: Webhook from LINE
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
          
          // Leader can change assignee during edit
          if (userId === LEADER_ID && assignee_id && assignee_id !== "") {
            const userMaster = await env.BANJONG_DB.prepare("SELECT user_name FROM authorized_users WHERE user_id = ?").bind(assignee_id).first();
            const userHistory = await env.BANJONG_DB.prepare("SELECT picture_url FROM daily_tasks WHERE user_id = ? AND picture_url IS NOT NULL LIMIT 1").bind(assignee_id).first();
            await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ?, blockers = ?, project_id = ?, user_id = ?, user_name = ?, picture_url = ? WHERE id = ?").bind(detail || "", blockers || null, project_id || null, assignee_id, userMaster?.user_name || "Unknown", userHistory?.picture_url || null, taskId).run();
          } else {
            await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ?, blockers = ?, project_id = ? WHERE id = ?").bind(detail || "", blockers || null, project_id || null, taskId).run();
          }
        } else {
          let targetUserId = userId;
          if (userId === LEADER_ID && assignee_id && assignee_id !== "") {
            targetUserId = assignee_id;
          }
          const userMaster = await env.BANJONG_DB.prepare("SELECT user_name FROM authorized_users WHERE user_id = ?").bind(targetUserId).first();
          const userHistory = await env.BANJONG_DB.prepare("SELECT picture_url FROM daily_tasks WHERE user_id = ? AND picture_url IS NOT NULL LIMIT 1").bind(targetUserId).first();
          const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
          await env.BANJONG_DB.prepare(`
            INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status, blockers, project_id) 
            VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?)
          `).bind(targetUserId, userMaster?.user_name || "Unknown", userHistory?.picture_url || null, thaiNow.toISOString().split('T')[0], detail || "", new Date().toISOString(), blockers || null, project_id || null).run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/manage-project")) {
        if (userId !== LEADER_ID) return new Response("Forbidden", { status: 403 });
        const { action, id, name, color } = await request.json();
        if (action === 'add') {
          await env.BANJONG_DB.prepare("INSERT INTO projects (name, color) VALUES (?, ?)").bind(name, color).run();
        } else if (action === 'edit') {
          await env.BANJONG_DB.prepare("UPDATE projects SET name = ?, color = ? WHERE id = ?").bind(name, color, id).run();
        } else if (action === 'delete') {
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET project_id = NULL WHERE project_id = ?").bind(id).run();
          await env.BANJONG_DB.prepare("DELETE FROM projects WHERE id = ?").bind(id).run();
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
    :root { --primary: #FF007F; --primary-light: rgba(255, 0, 127, 0.1); --bg: #FDF9FB; --text: #1C1C1E; --sub: #8E8E93; --shadow: 0 4px 15px rgba(0,0,0,0.05); --note: #E8F5FF; --note-text: #007AFF; --my-task: #FFF9FA; }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { font-family: 'Kanit', sans-serif; background: var(--bg); margin: 0; color: var(--text); overflow-x: hidden; }
    .header { background: white; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; position: sticky; top: 0; z-index: 110; border-bottom: 1px solid #FFECF3; }
    .header h1 { font-size: 16px; margin: 0; font-weight: 700; color: var(--primary); }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .filter-pill { font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 20px; border: 1.5px solid #F2F2F7; background: #F8F8F8; color: #AEAEB2; cursor: pointer; transition: 0.2s; }
    .filter-pill.active { border-color: var(--primary); background: var(--primary-light); color: var(--primary); }
    .avatar-main { width: 32px; height: 32px; min-width: 32px; border-radius: 9px; border: 1.5px solid var(--primary); object-fit: cover; }
    .icon-btn { font-size: 18px; cursor: pointer; color: var(--sub); }
    .tabs { display: flex; background: white; position: sticky; top: 55px; z-index: 100; padding: 4px 8px; gap: 4px; border-bottom: 1px solid #F2F2F7; }
    .tab { flex: 1; text-align: center; padding: 8px 0; font-size: 12px; font-weight: 700; color: #AEAEB2; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .tab.active { color: var(--primary); border-bottom: 2px solid var(--primary); }
    .badge { font-size: 10px; padding: 0px 7px; border-radius: 8px; background: #F2F2F7; color: #8E8E93; font-weight: 600; }
    .active .badge { background: var(--primary-light); color: var(--primary); }
    .project-track { background: white; padding: 12px 15px; display: flex; gap: 12px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid #F2F2F7; }
    .project-track::-webkit-scrollbar { display: none; }
    .project-mini { min-width: 100px; background: #FFF9FA; padding: 8px; border-radius: 10px; border: 1px solid #FFECF3; }
    .pj-name { font-size: 10px; font-weight: 700; color: var(--sub); display: block; margin-bottom: 4px; }
    .pj-bar-bg { height: 4px; background: #EEE; border-radius: 2px; overflow: hidden; margin-top: 4px; }
    .pj-bar-fill { height: 100%; background: var(--primary); transition: 0.5s; }
    .pj-percent { font-size: 11px; font-weight: 700; color: var(--text); }
    .user-group { background: white; margin: 8px 12px; border-radius: 14px; box-shadow: var(--shadow); overflow: hidden; }
    .user-header { display: flex; align-items: center; padding: 8px 12px; background: #FFF9FB; border-bottom: 0.5px solid #FFF0F6; font-size: 11px; font-weight: 700; color: var(--sub); }
    .user-pic { width: 18px; height: 18px; border-radius: 4px; margin-right: 8px; object-fit: cover; }
    .task-item { display: flex; align-items: center; padding: 10px 12px; border-bottom: 0.5px solid #FDF9FB; gap: 10px; }
    .task-item.is-me { border-left: 3px solid var(--primary); background: var(--my-task); }
    .task-body { flex: 1; min-width: 0; cursor: pointer; }
    .task-content { font-size: 14px; margin: 0; line-height: 1.35; color: var(--text); font-weight: 400; }
    .task-date { font-size: 10px; color: var(--sub); white-space: nowrap; margin-left: 8px; float: right; margin-top: 2px; font-weight: 500; }
    .task-note { background: var(--note); color: var(--note-text); font-size: 11px; padding: 6px 10px; border-radius: 8px; margin-top: 8px; display: block; white-space: pre-wrap; border-left: 3px solid var(--note-text); line-height: 1.4; }
    .pj-tag { font-size: 9px; font-weight: 700; color: white; padding: 1px 5px; border-radius: 4px; margin-bottom: 4px; display: inline-block; }
    .btn-side { width: 36px; height: 36px; border-radius: 10px; background: #F8F8F8; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
    .fab-add { position: fixed; bottom: 25px; right: 20px; width: 54px; height: 54px; background: var(--primary); border-radius: 16px; display: flex; align-items: center; justify-content: center; border: none; box-shadow: 0 6px 18px rgba(255,0,127,0.3); z-index: 500; }
    #sheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.3); z-index: 1000; display: none; backdrop-filter: blur(2px); }
    #bottom-sheet, #settings-sheet { position: fixed; bottom: 0; left: 0; right: 0; background: white; border-radius: 20px 20px 0 0; padding: 20px 20px 35px; transform: translateY(100%); transition: 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.15); z-index: 1001; max-height: 90vh; overflow-y: auto; }
    body.editing #bottom-sheet, body.setting #settings-sheet { transform: translateY(0); }
    .sheet-label { font-size: 12px; font-weight: 700; color: var(--sub); margin: 15px 0 6px; display: block; }
    .sheet-textarea { width: 100%; border: 1.5px solid #FFECF3; border-radius: 12px; padding: 12px; font-family: inherit; font-size: 16px; outline: none; background: #FAFAFA; resize: none; }
    .sheet-comment { height: 70px; border-color: #E8F5FF; background: #F9FCFF; }
    .input-box { width: 100%; border: 1.5px solid #F2F2F7; border-radius: 12px; padding: 10px; font-family: inherit; font-size: 15px; outline: none; background: #FAFAFA; margin-bottom: 10px; }
  </style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body>
  <div class="header"><h1>บรรจง Pro</h1><div class="header-actions"><div id="filter-all" class="filter-pill active" onclick="setFilter('all')">ทีม</div><div id="filter-me" class="filter-pill" onclick="setFilter('me')">ฉัน</div><div id="leader-settings" style="display:none;" class="icon-btn" onclick="openSettings()">⚙️</div><img id="my-avatar" class="avatar-main" src="https://cdn-icons-png.flaticon.com/512/149/149071.png"></div></div>
  <div id="project-dashboard" class="project-track"></div>
  <div class="tabs"><div class="tab" id="tab-todo" onclick="switchLane('todo')">TODO <span class="badge" id="b-todo">0</span></div><div class="tab" id="tab-doing" onclick="switchLane('doing')">DOING <span class="badge" id="b-doing">0</span></div><div class="tab" id="tab-done" onclick="switchLane('done')">DONE <span class="badge" id="b-done">0</span></div></div>
  <div id="app-content"></div>
  <button class="fab-add" onclick="openAddSheet()"><svg viewBox="0 0 24 24" width="24" height="24" stroke="white" stroke-width="3" fill="none"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>
  <div id="sheet-bg" onclick="closeAll()"></div>
  <div id="bottom-sheet">
    <h3 id="sheet-title" style="margin-top:0;font-size:17px;font-weight:700;">📝 จัดการงาน</h3>
    <label class="sheet-label">เนื้องาน</label><textarea id="edit-text" class="sheet-textarea" style="height:80px;" placeholder="ระบุสิ่งที่ต้องทำ..."></textarea>
    <div style="display:flex; gap:10px;"><div style="flex:1;"><label class="sheet-label">โปรเจกต์</label><select id="edit-project" class="input-box" style="height:44px;"></select></div><div id="assignee-area" style="flex:1; display:none;"><label class="sheet-label">มอบหมายให้</label><select id="edit-assignee" class="input-box" style="height:44px;"></select></div></div>
    <label class="sheet-label">Comment / บันทึกเพิ่มเติม</label><textarea id="edit-blockers" class="sheet-textarea sheet-comment" placeholder="ใส่คอมเมนต์สั่งงานที่นี่..."></textarea>
    <div style="display:flex; gap:10px; margin-top:20px;"><button id="btn-mic" style="width:48px;height:48px;border-radius:14px;background:var(--primary-light);color:var(--primary);border:none;display:flex;align-items:center;justify-content:center;" onclick="toggleMic()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line></svg></button><button onclick="closeAll()" style="flex:1; background:#F2F2F7; border:none; border-radius:12px; font-weight:700; color:#8E8E93;">ยกเลิก</button><button onclick="handleSave()" style="flex:2; background:var(--primary); color:white; border:none; border-radius:12px; font-weight:700; height:48px;">บันทึก</button></div>
  </div>
  <div id="settings-sheet">
    <h3 style="margin-top:0;">⚙️ จัดการโปรเจกต์</h3>
    <div id="pj-manager-list" style="margin-bottom:15px; max-height:200px; overflow-y:auto;"></div>
    <div id="pj-form-area" style="border-top:1px solid #F2F2F7; padding-top:15px;">
      <h4 id="pj-form-title" style="margin:0 0 10px;">+ เพิ่มโปรเจกต์</h4>
      <input id="new-pj-name" type="text" class="input-box" placeholder="ชื่อโปรเจกต์...">
      <div style="display:flex; gap:10px; align-items:center; margin-bottom:10px;"><label style="font-size:12px;font-weight:700;color:var(--sub);">สีประจำ:</label><input id="new-pj-color" type="color" style="border:none; width:50px; height:30px; padding:0; background:none;" value="#FF007F"></div>
      <button id="pj-submit-btn" onclick="manageProject('add')" style="width:100%; background:var(--primary); color:white; border:none; border-radius:12px; font-weight:700; height:44px;">เพิ่มโปรเจกต์</button>
      <button id="pj-submit-btn-edit" onclick="manageProject('edit')" style="width:100%; background:#007AFF; color:white; border:none; border-radius:12px; font-weight:700; height:44px; display:none;">บันทึกการแก้ไข</button>
      <button id="pj-cancel-btn" onclick="resetPjForm()" style="width:100%; background:#F8F8F8; border:none; border-radius:12px; font-weight:700; height:44px; margin-top:10px; color:var(--sub); display:none;">ยกเลิก</button>
    </div>
    <button onclick="closeAll()" style="width:100%; background:#F2F2F7; border:none; border-radius:12px; font-weight:700; height:44px; margin-top:20px; color:var(--sub);">ปิด</button>
  </div>
  <script>
    const API_URL = window.location.origin;
    let myUserId = ''; let tasksData = []; let projects = []; let team = []; let currentLane = 'todo'; let currentFilter = 'all'; isLeader = false; let currentEditId = null; let currentPjEditId = null;
    function formatTime(isoStr) { if(!isoStr) return ''; const d = new Date(isoStr); return d.toLocaleDateString('th-TH', {day:'numeric', month:'short'}) + ' ' + d.toLocaleTimeString('th-TH', {hour:'2-digit', minute:'2-digit'}); }
    async function loadData() { if(!myUserId) return; try { const res = await fetch(API_URL + '/api/team-tasks', { headers: { 'x-user-id': myUserId } }); const data = await res.json(); tasksData = data.tasks; projects = data.projects; team = data.team; isLeader = data.isLeader; if(isLeader) document.getElementById('leader-settings').style.display = 'block'; render(); updateProjectStats(); setupFormOptions(); renderProjectManager(); } catch(e) { console.error(e); } }
    function setupFormOptions() {
      let pjHtml = '<option value="">- งานทั่วไป -</option>';
      projects.forEach(p => pjHtml += '<option value="'+p.id+'">'+p.name+'</option>');
      document.getElementById('edit-project').innerHTML = pjHtml;

      if(isLeader) {
        document.getElementById('assignee-area').style.display = 'block';
        let tmHtml = '<option value="">- ไม่ระบุ / จดเอง -</option>';
        team.forEach(m => {
          if(m.user_id !== myUserId) {
            tmHtml += '<option value="'+m.user_id+'">'+m.user_name+'</option>';
          }
        });
        document.getElementById('edit-assignee').innerHTML = tmHtml;
      }
    }
    function updateProjectStats() { let html = ''; projects.forEach(p => { const pTasks = tasksData.filter(t => t.project_id === p.id); if(pTasks.length > 0) { const done = pTasks.filter(t => t.status === 'done').length; const pct = Math.round((done / pTasks.length) * 100); html += '<div class="project-mini"><span class="pj-name" style="color:'+(p.color||'var(--primary)')+'">'+p.name+'</span><div style="display:flex; justify-content:space-between; align-items:center;"><span class="pj-percent">'+pct+'%</span><small style="font-size:8px;color:var(--sub);">'+done+'/'+pTasks.length+'</small></div><div class="pj-bar-bg"><div class="pj-bar-fill" style="width:'+pct+'%; background:'+(p.color || 'var(--primary)')+';"></div></div></div>'; } }); document.getElementById('project-dashboard').innerHTML = html || '<div style="font-size:11px;color:var(--sub);padding:5px;">ยังไม่มีงานโปรเจกต์</div>'; }
    function renderProjectManager() { let html = ''; projects.forEach(p => { html += '<div class="pj-list-item"><div><b style="color:'+p.color+';">●</b> '+p.name+'</div><div><button onclick="startEditProject('+p.id+', \\''+p.name+'\\', \\''+p.color+'\\')" style="border:none; background:none; color:#007AFF; font-size:11px; font-weight:700; margin-right:12px;">แก้ไข</button><button onclick="manageProject(\\'delete\\', '+p.id+')" style="border:none; background:none; color:#FF3B30; font-size:11px; font-weight:700;">ลบ</button></div></div>'; }); document.getElementById('pj-manager-list').innerHTML = html || 'ยังไม่มีโปรเจกต์'; }
    function startEditProject(id, name, color) { currentPjEditId = id; document.getElementById('pj-form-title').innerText = '📝 แก้ไขโปรเจกต์'; document.getElementById('new-pj-name').value = name; document.getElementById('new-pj-color').value = color; document.getElementById('pj-submit-btn').style.display = 'none'; document.getElementById('pj-submit-btn-edit').style.display = 'block'; document.getElementById('pj-cancel-btn').style.display = 'block'; }
    function resetPjForm() { currentPjEditId = null; document.getElementById('pj-form-title').innerText = '+ เพิ่มโปรเจกต์'; document.getElementById('new-pj-name').value = ''; document.getElementById('pj-submit-btn').style.display = 'block'; document.getElementById('pj-submit-btn-edit').style.display = 'none'; document.getElementById('pj-cancel-btn').style.display = 'none'; }
    async function manageProject(action) { const id = currentPjEditId; const name = document.getElementById('new-pj-name').value; const color = document.getElementById('new-pj-color').value; if(action !== 'delete' && !name) return; if(action === 'delete' && !confirm('ลบโปรเจกต์นี้?')) return; const res = await fetch(API_URL+'/api/manage-project', {method:'POST', body:JSON.stringify({action, id, name, color}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}}); if(res.ok) { resetPjForm(); await loadData(); } }
    function setFilter(f) { currentFilter = f; document.getElementById('filter-all').classList.toggle('active', f === 'all'); document.getElementById('filter-me').classList.toggle('active', f === 'me'); render(); }
    function switchLane(lane) { currentLane = lane; render(); }
    function render() {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + currentLane));
      const forBadge = (currentFilter === 'me') ? tasksData.filter(t => t.user_id === myUserId) : tasksData;
      ['todo', 'doing', 'done'].forEach(s => { const b = document.getElementById('b-'+s); if(b) b.innerText = forBadge.filter(t => t.status === s).length; });
      let html = ''; const laneTasks = forBadge.filter(t => t.status === currentLane);
      if(laneTasks.length === 0) html = '<div style="text-align:center; padding:100px 20px; color:#AEAEB2; font-size:13px;">ไม่มีงานค้าง</div>';
      else {
        const grouped = {};
        laneTasks.forEach(t => { if(!grouped[t.user_id]) grouped[t.user_id] = {name:t.user_name, pic:t.picture_url, tasks:[]}; grouped[t.user_id].tasks.push(t); });
        Object.values(grouped).forEach(user => {
          html += '<div class="user-group"><div class="user-header"><img src="'+(user.pic || 'https://cdn-icons-png.flaticon.com/512/149/149071.png')+'" class="user-pic"><span>'+user.name+'</span></div>';
          user.tasks.forEach(t => {
            const isMe = t.user_id === myUserId; let btnHtml = '';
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
    function openEdit(id) { 
      const t = tasksData.find(x => x.id === id); if(!t) return; 
      currentEditId = id; 
      document.getElementById('edit-text').value = t.task_detail; 
      document.getElementById('edit-blockers').value = t.blockers || ''; 
      document.getElementById('edit-project').value = t.project_id || ''; 
      if(isLeader) document.getElementById('edit-assignee').value = t.user_id; // Set current owner
      document.body.classList.add('editing'); document.getElementById('sheet-bg').style.display='block'; 
    }
    function openSettings() { document.body.classList.add('setting'); document.getElementById('sheet-bg').style.display='block'; }
    function closeAll() { document.body.classList.remove('editing', 'setting'); document.getElementById('sheet-bg').style.display='none'; resetPjForm(); }
    async function handleSave() { 
      try {
        const detail = document.getElementById('edit-text').value.trim(); 
        const blockers = document.getElementById('edit-blockers').value.trim(); 
        const project_id = document.getElementById('edit-project').value; 
        const assigneeEl = document.getElementById('edit-assignee');
        const assignee_id = (isLeader && assigneeEl && assigneeEl.value !== "") ? assigneeEl.value : null; 
        if(!detail) return; 
        const res = await fetch(API_URL + (currentEditId ? '/api/update-task-full' : '/api/add-task-web'), { 
          method:'POST', 
          body:JSON.stringify({taskId:currentEditId, detail, blockers, project_id, assignee_id}), 
          headers:{'Content-Type':'application/json', 'x-user-id':myUserId}
        }); 
        if(res.ok) { closeAll(); await loadData(); } else { alert('ไม่สามารถบันทึกได้ครับ'); } 
      } catch(e) { alert('Save Error: ' + e.message); } 
    }
    function toggleMic() { const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)(); rec.lang = 'th-TH'; rec.onstart = () => document.getElementById('btn-mic').style.background = 'var(--primary)'; rec.onresult = (e) => { const t = e.results[0][0].transcript; if(t) document.getElementById('edit-text').value += t; }; rec.onend = () => document.getElementById('btn-mic').style.background = 'var(--primary-light)'; rec.start(); }
    liff.init({ liffId: "2009873087-2DE5mtCi" }).then(async () => { if (!liff.isLoggedIn()) { liff.login(); return; } const p = await liff.getProfile(); myUserId = p.userId; document.getElementById('my-avatar').src = p.pictureUrl; await loadData(); }).catch(err => console.error(err));
  </script></body></html>`;
}
