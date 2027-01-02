import React, { useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:4000";
const COLUMNS = [
  { key: "todo", label: "To Do" },
  { key: "in_progress", label: "In Progress" },
  { key: "done", label: "Done" },
];

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("mern_token") || "");
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tasks, setTasks] = useState([]);
  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newPriority, setNewPriority] = useState("medium");
  const [error, setError] = useState("");

  const fetchTasks = async (authToken = token) => {
    if (!authToken) return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (priorityFilter) params.set("priority", priorityFilter);
    const res = await fetch(`${API_BASE}/api/tasks?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.status === 401) {
      localStorage.removeItem("mern_token");
      setToken("");
      return;
    }
    const data = await res.json();
    setTasks(data.items || []);
  };

  useEffect(() => {
    fetchTasks();
  }, [token, query, priorityFilter]);

  const handleAuth = async (e) => {
    e.preventDefault();
    setError("");
    const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "login" ? { email, password } : { name, email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Authentication failed");
      return;
    }
    localStorage.setItem("mern_token", data.token);
    setToken(data.token);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const res = await fetch(`${API_BASE}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: newTitle.trim(), description: newDesc.trim(), priority: newPriority }),
    });
    if (res.ok) {
      setNewTitle("");
      setNewDesc("");
      fetchTasks();
    }
  };

  const updateStatus = async (taskId, status) => {
    await fetch(`${API_BASE}/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status }),
    });
    fetchTasks();
  };

  const deleteTask = async (taskId) => {
    await fetch(`${API_BASE}/api/tasks/${taskId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    fetchTasks();
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <form onSubmit={handleAuth} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <h1 className="text-2xl font-semibold">{mode === "login" ? "Login" : "Create Account"}</h1>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          {mode === "register" && (
            <input className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} required />
          )}
          <input className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="w-full bg-slate-950 border border-slate-700 rounded px-3 py-2" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-500 rounded py-2 font-medium">
            {mode === "login" ? "Login" : "Register"}
          </button>
          <button type="button" onClick={() => setMode(mode === "login" ? "register" : "login")} className="text-sm text-slate-400 hover:text-white">
            {mode === "login" ? "Need an account? Register" : "Already have an account? Login"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <h1 className="text-2xl font-semibold">MERN Task Manager</h1>
        <div className="flex items-center gap-3">
          <input className="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm" placeholder="Search tasks..." value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
            <option value="">All priorities</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <button onClick={() => { localStorage.removeItem("mern_token"); setToken(""); }} className="text-sm text-slate-400 hover:text-white">Logout</button>
        </div>
      </header>

      <form onSubmit={handleCreate} className="flex flex-wrap gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
        <input className="flex-1 min-w-48 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-sm" placeholder="Task title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required />
        <input className="flex-1 min-w-48 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-sm" placeholder="Description" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
        <select className="bg-slate-950 border border-slate-700 rounded px-3 py-2 text-sm" value={newPriority} onChange={(e) => setNewPriority(e.target.value)}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <button type="submit" className="bg-indigo-600 hover:bg-indigo-500 rounded px-4 py-2 text-sm font-medium">+ Add Task</button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {COLUMNS.map((col) => (
          <section key={col.key} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <h2 className="font-medium text-slate-300">{col.label}</h2>
            {tasks.filter((t) => t.status === col.key).map((task) => (
              <article key={task._id} className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-medium text-sm">{task.title}</h3>
                  <span className="text-xs uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">{task.priority}</span>
                </div>
                {task.description && <p className="text-xs text-slate-400">{task.description}</p>}
                <div className="flex items-center justify-between pt-1">
                  <select className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs" value={task.status} onChange={(e) => updateStatus(task._id, e.target.value)}>
                    {COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                  <button onClick={() => deleteTask(task._id)} className="text-xs text-rose-400 hover:text-rose-300">Delete</button>
                </div>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
