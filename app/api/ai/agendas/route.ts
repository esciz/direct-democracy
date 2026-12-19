import { agendaFilters, searchRoute } from "@/lib/ai/http";
import { searchAgendas } from "@/lib/ai/service";

export const GET = searchRoute(agendaFilters, searchAgendas);
