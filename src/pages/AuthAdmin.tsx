import { useState, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Loader2, ArrowLeft, Eye, EyeOff } from "lucide-react";
import logoIcon from "@/assets/logo-icon.png.asset.json";

export default function AuthAdmin() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notRobot, setNotRobot] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      await checkAdminAndRedirect(data.session.user.id);
    });
  }, []);

  async function checkAdminAndRedirect(userId: string) {
    try {
      const { data: roles, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);

      const isAdmin = !error && (roles || []).some((r: any) => r.role === "admin");
      if (!isAdmin) {
        await supabase.auth.signOut();
        toast({
          title: "Acesso negado",
          description: "Esta área é restrita a administradores.",
          variant: "destructive"
        });
        return;
      }

      navigate("/admin");
    } catch (err) {
      console.error("Redirect check error:", err);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!notRobot) {
      toast({ title: "Confirme que você não é um robô", variant: "destructive" });
      return;
    }
    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      
      const userId = data.user!.id;
      const { data: roles, error: tableError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (tableError) throw new Error(`Erro de permissão: ${tableError.message}`);
      const hasAdmin = (roles || []).some((r: any) => r.role === "admin");
      if (!hasAdmin) {
        await supabase.auth.signOut();
        throw new Error("Usuário não possui privilégios de administrador.");
      }


      navigate("/admin");
    } catch (e: any) {
      let message = e.message === "Invalid login credentials" ? "Credenciais inválidas." : e.message;
      if (e.message?.includes("Database error querying schema") || e.message?.includes("permission denied for function")) {
        message = "Não foi possível validar sua permissão agora. Tente novamente em alguns segundos.";
      }

      toast({ 
        title: "Falha no acesso", 
        description: message, 
        variant: "destructive" 
      });
    } finally { 
      setLoading(false); 
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] p-4">
      <Card className="w-full max-w-md p-8 border-[#E0E0E0] bg-white text-[#242424] shadow-xl">
        <Link to="/" className="inline-flex items-center gap-2 text-xs text-[#616161] hover:text-[#0F6CBD] mb-6 transition-colors">
          <ArrowLeft className="w-3 h-3" /> Voltar ao site
        </Link>
        
        <div className="flex flex-col items-center gap-4 mb-8">
          <div className="flex items-center gap-3">
            <img src="/assets/logo.png" alt="Logo" className="h-20 w-auto object-contain" />
            <div className="flex flex-col leading-[0.8] text-left">
              <span className="font-heading font-bold text-[18px] tracking-tighter text-[#242424]">
                CoWorking
              </span>
              <span className="font-heading font-bold text-[42px] tracking-tighter leading-[0.8] text-orange-500">
                013
              </span>
            </div>
          </div>
        </div>

        <p className="text-sm text-[#616161] mb-8 border-l-2 border-[#0F6CBD] pl-4 py-1 italic">
          Área exclusiva para gestão do Coworking 013.
        </p>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label className="text-[#242424]">Email Administrativo</Label>
            <Input 
              type="email" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              required 
              className="bg-white text-[#242424]"
              placeholder="admin@coworking013.com.br"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-[#242424]">Senha</Label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="bg-white text-[#242424] pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#707070] hover:text-[#0F6CBD] transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-3 rounded-lg border border-[#D1D1D1] bg-white px-4 py-3 cursor-pointer hover:bg-[#F5F5F5] transition-colors">
            <Checkbox 
              checked={notRobot} 
              onCheckedChange={(v) => setNotRobot(!!v)}
              className="border-[#616161] data-[state=checked]:bg-[#0F6CBD] data-[state=checked]:border-[#0F6CBD]"
            />
            <span className="text-sm font-medium text-[#242424]">Verificação de Segurança</span>
            <span className="ml-auto text-[10px] uppercase tracking-wide text-[#616161] font-semibold">Obrigatório</span>
          </label>

          <Button
            type="submit"
            disabled={loading || !notRobot}
            className="w-full bg-[#0F6CBD] hover:bg-[#115EA3] text-white h-10 text-sm"
          >
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : "ACESSAR SISTEMA"}
          </Button>
        </form>

        <div className="mt-8 pt-6 border-t border-[#E0E0E0] flex flex-col items-center gap-2">
          <p className="text-[10px] text-[#707070] uppercase tracking-tighter">Powered by Coworking 013 Security</p>
        </div>
      </Card>
    </div>
  );
}
