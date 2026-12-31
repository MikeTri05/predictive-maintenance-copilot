import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import {
  Activity,
  Zap,
  Thermometer,
  AlertTriangle,
  CheckCircle,
  Bot,
  Send,
  Search,
  Bell,
  Settings,
  Cpu,
  Database,
  MessageSquare,
  ChevronRight,
  LayoutDashboard,
} from "lucide-react";
import MachinesAssets from "./components/MachinesAssets";
import DashboardContent from "./components/DashboardContent";
import MaintenanceLogs from "./components/MaintenanceLogs";
import SettingsPage from "./components/Settings";
import { RISK_CRITICAL, RISK_WARNING } from "./risk";
import useLiveFleet from "./live/useLiveFleet";
import { alertSummary, formatSimClock } from "./live/summary";

// ------------------------
// Gemini / Google Gen AI CONFIG
// ------------------------

// Panggilan Gemini lewat server (/api/copilot), supaya API key tidak ikut ke browser.
// Lokal: dilayani middleware di vite.config.js. Vercel: api/copilot.js.
const COPILOT_ENDPOINT = "/api/copilot";

// ------------------------
// UI COMPONENTS
// ------------------------

// Sidebar
const Sidebar = ({ activeTab, setActiveTab }) => {
  const menuItems = [
    { id: "dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { id: "machines", icon: Cpu, label: "Machines Assets" },
    { id: "logs", icon: Database, label: "Maintenance Logs" },
    { id: "settings", icon: Settings, label: "Settings" },
  ];

  return (
    <div className="w-20 lg:w-64 bg-slate-900 text-white flex flex-col h-screen transition-all duration-300 shadow-xl z-20 sticky top-0">
      <div className="h-16 flex items-center justify-center lg:justify-start lg:px-6 border-b border-slate-800">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center mr-0 lg:mr-3">
          <Activity className="w-5 h-5 text-white" />
        </div>
        <span className="hidden lg:block font-bold text-lg tracking-tight">
          Mainten<span className="text-blue-400">X</span>
        </span>
      </div>

      <nav className="flex-1 py-6">
        {menuItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`w-full flex items-center px-4 lg:px-6 py-3 transition-colors ${
              activeTab === item.id
                ? "bg-blue-600/10 text-blue-400 border-r-4 border-blue-600"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <item.icon className="w-6 h-6 lg:w-5 lg:h-5" />
            <span className="hidden lg:block ml-3 font-medium text-sm">
              {item.label}
            </span>
          </button>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-800">
        <div className="flex items-center justify-center lg:justify-start gap-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-purple-500 to-blue-500 flex items-center justify-center text-xs font-bold">
            FE
          </div>
          <div className="hidden lg:block">
            <p className="text-sm font-medium">Team A25-CS057</p>
            <p className="text-xs text-slate-500">Admin Access</p>
          </div>
        </div>
      </div>
    </div>
  );
};

const StatCard = ({ title, value, trend, icon: Icon, color, trendUp }) => (
  <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow">
    <div className="flex justify-between items-start">
      <div>
        <p className="text-sm font-medium text-slate-500 mb-1">{title}</p>
        <h3 className="text-2xl font-bold text-slate-800">{value}</h3>
      </div>
      <div className={`p-2 rounded-lg ${color}`}>
        {Icon && <Icon className="w-5 h-5 text-white" />}
      </div>
    </div>
    <div className="mt-4 flex items-center text-xs">
      <span
        className={`font-medium ${
          trendUp ? "text-emerald-600" : "text-rose-600"
        } flex items-center`}
      >
        {trend}
      </span>
      <span className="text-slate-400 ml-2">vs last week</span>
    </div>
  </div>
);

// Machine Row
const MachineRow = ({ machine, onSelect }) => {
  const statusColor =
    machine.status === "Normal"
      ? "bg-emerald-100 text-emerald-700"
      : machine.status === "Warning"
      ? "bg-amber-100 text-amber-700"
      : "bg-rose-100 text-rose-700";

  return (
    <tr
      onClick={() => onSelect(machine)}
      className="hover:bg-slate-50 cursor-pointer border-b border-slate-100 transition-colors"
    >
      <td className="px-6 py-4 font-medium text-slate-700">#{machine.uid}</td>
      <td className="px-6 py-4 text-slate-500">{machine.type} Variant</td>
      <td className="px-6 py-4">
        <div className="flex items-center gap-2">
          <Thermometer className="w-4 h-4 text-slate-400" />
          <span className="text-slate-600">
            {machine.processTemp.toFixed(2)} K
          </span>
        </div>
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-slate-400" />
          <span className="text-slate-600">{machine.rpm.toFixed(2)} RPM</span>
        </div>
      </td>
      <td className="px-6 py-4">
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold ${statusColor}`}
        >
          {machine.status}
        </span>
      </td>
      <td className="px-6 py-4">
        <div className="w-full bg-slate-200 rounded-full h-2 max-w-[80px]">
          <div
            className={`h-2 rounded-full ${
              machine.risk > RISK_CRITICAL
                ? "bg-rose-500"
                : machine.risk > RISK_WARNING
                ? "bg-amber-500"
                : "bg-emerald-500"
            }`}
            style={{ width: `${machine.risk}%` }}
          ></div>
        </div>
        <span className="text-xs text-slate-400 mt-1 block">
          {machine.risk}% Risk
        </span>
      </td>
      <td className="px-6 py-4 text-right">
        <ChevronRight className="w-5 h-5 text-slate-300 inline" />
      </td>
    </tr>
  );
};

// Copilot Chat (terhubung ke Gemini) – sekarang dapat semua mesin
const CopilotChat = ({
  isOpen,
  toggleChat,
  selectedMachine,
  dashboardStats,
  totalMachines,
  machines,
  alerts,
}) => {
  const [messages, setMessages] = useState([
    {
      id: 1,
      type: "bot",
      text: "Halo Engineer! Saya Predictive Maintenance Copilot. Tanyakan apa saja tentang status mesin, risiko kegagalan, atau rekomendasi maintenance.",
    },
  ]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(scrollToBottom, [messages]);

  // Panggil Gemini API dengan konteks dashboard + SEMUA MESIN
  const askGemini = async (conversationMessages) => {
    // Build konteks mesin terpilih
    const machineContext = selectedMachine
      ? `Mesin terpilih:
  - ID: ${selectedMachine.uid}
  - Model: ${selectedMachine.type}
  - Status: ${selectedMachine.status}
  - Risiko: ${selectedMachine.risk}%
  - Temperatur proses: ${selectedMachine.processTemp.toFixed(2)} K
  - RPM: ${selectedMachine.rpm.toFixed(2)} RPM
  - Getaran (tool wear): ${selectedMachine.wear.toFixed(2)}
  - Torque load (proxy dari volt): ${selectedMachine.torque.toFixed(2)}`
      : "Belum ada mesin yang dipilih di UI.";

    const fleetContext =
      dashboardStats && typeof totalMachines === "number"
        ? `Ringkasan fleet:
  - Total mesin: ${totalMachines}
  - Rata-rata temperatur: ${dashboardStats.avgTempCurrent.toFixed(2)} K
  - Jumlah mesin critical: ${dashboardStats.criticalCount}
  - Healthy status (model-based): ${dashboardStats.healthyScore.toFixed(0)}%`
        : "Ringkasan fleet tidak tersedia.";

    // Daftar semua mesin untuk pertanyaan seperti "kirim semua UID"
    const machinesListContext =
      machines && machines.length
        ? `Daftar ringkas semua mesin (maksimal ${machines.length}):
  ${machines
    .map(
      (m) =>
        `- UID ${m.uid} | model ${m.type} | status ${m.status} | risk ${m.risk}% | temp ${m.processTemp.toFixed(
          1
        )} K | rpm ${m.rpm.toFixed(0)}`
    )
    .join("\n")}`
        : "Daftar mesin tidak tersedia di konteks.";

    const systemInstruction = `
  Kamu adalah "MaintenX Predictive Maintenance Copilot", asisten untuk dashboard monitoring mesin industri.

  Tujuan:
  - Membantu engineer memahami kondisi mesin, risiko kegagalan, dan prioritas maintenance.
  - Fokus hanya pada konteks predictive maintenance, sensor (pressure, RPM, vibration, volt), risk %, dan health status.
  - Kamu memiliki akses ke data SEMUA mesin pada daftar di bawah ini. Kamu boleh menjawab pertanyaan seperti:
    • "kirim semua UID"
    • "mesin mana dengan risk tertinggi"
    • "berapa banyak mesin model3 yang critical"
  - Jika user bertanya di luar konteks (misal politik, gosip, topik umum non-teknis), jawab singkat bahwa kamu hanya bisa membantu terkait status mesin dan maintenance.

  Format jawaban (WAJIB):
  1. Baris pertama: satu kalimat ringkas yang merangkum jawaban.
  2. Lanjutkan 3–8 bullet point dengan simbol "• " di awal baris.
  3. JANGAN gunakan markdown seperti **tebal**, _miring_, \`code\`, atau bullet dengan "-" / "*".
  4. Hindari paragraf panjang; utamakan poin-poin rapi.

  Bahasa:
  - Gunakan Bahasa Indonesia yang sopan dan mudah dipahami teknisi lapangan.

  Konteks data terbaru dari dashboard:
  ${machineContext}

  ${fleetContext}

  ${machinesListContext}

  ${alertSummary(alerts ?? [])}
  `.trim();

    // Ubah riwayat chat menjadi format contents
    const historyContents = conversationMessages.map((m) => ({
      role: m.type === "user" ? "user" : "model",
      parts: [{ text: m.text }],
    }));

    const contents = [
      {
        role: "user",
        parts: [{ text: systemInstruction }],
      },
      ...historyContents,
    ];

    try {
      const response = await fetch(COPILOT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Copilot API error ${response.status}`);
      }
      const rawText = data.text || "";

      // CLEANUP: buang markdown & rapikan bullet
      const cleanText = (rawText || "")
        .replace(/\*\*/g, "") // hapus **
        .replace(/^\s*[-*]\s+/gm, "• ") // bullet rapi
        .replace(/\n{3,}/g, "\n\n") // rapikan newline
        .trim();

      return (
        cleanText ||
        "Maaf, Copilot tidak bisa mendapatkan jawaban dari model saat ini. Coba ulangi beberapa saat lagi."
      );
    } catch (error) {
      console.error("Error calling Gemini API:", error);
      return "Terjadi error saat menghubungi Copilot. Coba ulangi beberapa saat lagi.";
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || isSending) return;

    const userMsg = { id: Date.now(), type: "user", text: input.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setIsSending(true);

    const botText = await askGemini(newMessages);
    const botMsg = { id: Date.now() + 1, type: "bot", text: botText };
    setMessages((prev) => [...prev, botMsg]);
    setIsSending(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-full md:w-96 bg-white shadow-2xl border-l border-slate-200 transform transition-transform duration-300 z-50 flex flex-col">
      <div className="h-16 bg-gradient-to-r from-blue-600 to-indigo-700 flex items-center justify-between px-6 text-white shrink-0">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5" />
          <h2 className="font-semibold">AI Copilot</h2>
        </div>
        <button onClick={toggleChat} className="p-1 hover:bg-white/20 rounded">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${
              msg.type === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[80%] p-3 rounded-lg text-sm shadow-sm ${
                msg.type === "user"
                  ? "bg-blue-600 text-white rounded-br-none"
                  : "bg-white text-slate-700 border border-slate-200 rounded-bl-none whitespace-pre-line"
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}
        {isSending && (
          <div className="flex justify-start">
            <div className="max-w-[80%] p-3 rounded-lg text-sm shadow-sm bg-white text-slate-500 border border-slate-200 rounded-bl-none italic">
              Copilot sedang menganalisis data mesin...
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="p-4 bg-white border-t border-slate-200 shrink-0"
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tanya tentang status mesin..."
            className="flex-1 px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
          />
          <button
            type="submit"
            disabled={isSending}
            className={`p-2 rounded-lg text-white transition-colors ${
              isSending
                ? "bg-slate-400 cursor-not-allowed"
                : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mt-2 text-center">
          AI dapat membuat kesalahan. Selalu verifikasi data sebelum mengambil
          tindakan.
        </p>
      </form>
    </div>
  );
};

// ------------------------
// MAIN APP
// ------------------------
export default function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [isChatOpen, setIsChatOpen] = useState(true);
  const [selectedUid, setSelectedUid] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const live = useLiveFleet();
  const { machines, stats: dashboardStats, chartFor } = live;

  // Mesin terpilih diturunkan dari daftar mesin terbaru; default mesin pertama.
  const selectedMachine =
    machines.find((m) => m.uid === selectedUid) ?? machines[0] ?? null;
  const chartData = chartFor(selectedMachine?.uid);
  const selectMachine = (machine) => setSelectedUid(machine.uid);

  // Data mock Maintenance Logs (sementara) jangan dibuat ulang tiap tick:
  // cukup saat daftar mesin berganti.
  const uidKey = machines.map((m) => m.uid).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const logMachines = useMemo(() => machines, [uidKey]);

  const pageTitle =
    activeTab === "dashboard"
      ? "Overview Dashboard"
      : activeTab === "machines"
      ? "Machine Assets"
      : activeTab === "logs"
      ? "Maintenance Logs"
      : "Settings";

  // Settings page doesn't require machine data, so allow it to render even during loading
  if (activeTab !== "settings" && (live.loading || live.error || !selectedMachine || !dashboardStats)) {
    return (
      <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
        <div className="flex-1 flex flex-col h-screen">
          <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 sticky top-0 z-10">
            <div className="flex items-center gap-4">
              <h1 className="text-xl font-bold text-slate-800">{pageTitle}</h1>
            </div>
          </header>
          <main className="flex-1 overflow-y-auto p-8">
            <div className="flex justify-center items-center h-full">
              {live.error ? (
                <div className="text-center" role="alert">
                  <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
                  <p className="font-semibold text-slate-800">
                    Failed to load machine data
                  </p>
                  <p className="text-sm text-slate-500 mt-1">{live.error}</p>
                  <button
                    onClick={live.retry}
                    className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
                  <span className="ml-4 text-slate-600">
                    Loading machine data & predictions...
                  </span>
                </>
              )}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

      <div
        className={`flex-1 min-w-0 flex flex-col h-screen transition-all duration-300 ${
          isChatOpen && "mr-0 md:mr-96"
        }`}
      >
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between gap-3 px-4 sm:px-8 sticky top-0 z-10">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <h1 className="text-xl font-bold text-slate-800 truncate">
              {pageTitle}
            </h1>
            <span
              className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap ${
                live.paused
                  ? "bg-amber-100 text-amber-700"
                  : "bg-green-100 text-green-700 animate-pulse"
              }`}
            >
              {live.paused ? "❚❚ PAUSED" : "● LIVE"}
            </span>
            <span
              className="hidden sm:inline text-xs font-mono text-slate-500 whitespace-nowrap"
              title="Simulated time (1 tick = 1 hour)"
            >
              {formatSimClock(live.simTime)}
            </span>
            <button
              onClick={() => live.setPaused((p) => !p)}
              className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              {live.paused ? "Resume" : "Pause"}
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <div className="relative hidden sm:block">
              <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search asset ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-4 py-2 bg-slate-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-32 2xl:w-64"
              />
            </div>
            <button className="relative p-2 text-slate-500 hover:bg-slate-100 rounded-lg">
              <Bell className="w-5 h-5" />
              <span className="absolute top-1 right-1 w-2 h-2 bg-rose-500 rounded-full border-2 border-white"></span>
            </button>
            {!isChatOpen && (
              <button
                onClick={() => setIsChatOpen(true)}
                className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 shadow-sm"
              >
                <MessageSquare className="w-4 h-4" />
                Open Copilot
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-8">
          {activeTab === "machines" ? (
            <MachinesAssets
              machines={machines}
              onSelectMachine={selectMachine}
              onSearch={setSearchQuery}
              searchQuery={searchQuery}
            />
          ) : activeTab === "logs" ? (
            <MaintenanceLogs
              machines={logMachines}
              searchQuery={searchQuery}
            />
          ) : activeTab === "settings" ? (
            <SettingsPage />
          ) : (
            <DashboardContent
              machines={machines}
              selectedMachine={selectedMachine}
              chartData={chartData}
              dashboardStats={dashboardStats}
              onSelectMachine={selectMachine}
            />
          )}
        </main>
      </div>

      <CopilotChat
        isOpen={isChatOpen}
        toggleChat={() => setIsChatOpen(!isChatOpen)}
        selectedMachine={selectedMachine}
        dashboardStats={dashboardStats}
        totalMachines={machines.length}
        machines={machines}
        alerts={live.alerts}
      />
    </div>
  );
}
