import { BookOpen, Briefcase, Code, Dumbbell, Folder, GraduationCap, Heart, Home, Music, Palette, Plane, ShoppingCart, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Ícones que um projeto pode ter. A chave é o que fica gravado no registro. */
export const PROJECT_ICON_COMPONENTS: Record<string, { icon: LucideIcon; label: string }> = {
  Folder: { icon: Folder, label: 'Pasta' },
  GraduationCap: { icon: GraduationCap, label: 'Estudos' },
  BookOpen: { icon: BookOpen, label: 'Leitura' },
  Briefcase: { icon: Briefcase, label: 'Trabalho' },
  House: { icon: Home, label: 'Casa' },
  Heart: { icon: Heart, label: 'Saúde' },
  Dumbbell: { icon: Dumbbell, label: 'Treino' },
  Plane: { icon: Plane, label: 'Viagem' },
  ShoppingCart: { icon: ShoppingCart, label: 'Compras' },
  Code: { icon: Code, label: 'Código' },
  Music: { icon: Music, label: 'Música' },
  Palette: { icon: Palette, label: 'Arte' },
  Wallet: { icon: Wallet, label: 'Finanças' },
};

export const iconFor = (name: string | null): LucideIcon => PROJECT_ICON_COMPONENTS[name ?? '']?.icon ?? Folder;
export const COLOR_NAMES = ['Azul', 'Verde-água', 'Laranja', 'Magenta', 'Violeta', 'Ocre', 'Cinza', 'Verde'];
