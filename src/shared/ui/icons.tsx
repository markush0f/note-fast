import type { SVGProps } from "react";
import {
  ChatBubble as ChatBubbleIcon,
  SendDiagonal as SendDiagonalIcon,
  Sparks as SparksIcon,
  ArrowLeft as ArrowLeftIcon,
  Check as CheckIcon,
  Copy as CopyIcon,
  WarningCircle as WarningCircleIcon,
  Download as DownloadIcon,
  Upload as UploadIcon,
  HardDrive as HardDriveIcon,
  Laptop as LaptopIcon,
  OpenNewWindow as OpenNewWindowIcon,
  CloudCheck as CloudCheckIcon,
  Refresh as RefreshIcon,
  Plus as PlusIcon,
  Search as SearchIcon,
  Star as StarIcon,
  Trash as TrashIcon,
  Xmark as XmarkIcon,
  NavArrowDown as NavArrowDownIcon,
  NavArrowRight as NavArrowRightIcon,
  Page as PageIcon,
  Folder as FolderIcon,
  FolderPlus as FolderPlusIcon,
  EditPencil as EditPencilIcon,
  StatsUpSquare as StatsUpSquareIcon,
  Table2Columns as Table2ColumnsIcon,
  Bold as BoldIcon,
  Italic as ItalicIcon,
  Underline as UnderlineIcon,
  Strikethrough as StrikethroughIcon,
  Link as LinkIcon,
  ColorPicker as ColorPickerIcon,
  TextSize as TextSizeIcon,
  List as ListIcon,
  NumberedListLeft as NumberedListLeftIcon,
  TaskList as TaskListIcon,
  Quote as QuoteIcon,
  Code as CodeIcon,
  Undo as UndoIcon,
  Redo as RedoIcon,
  Book as BookIcon,
  LightBulb as LightBulbIcon,
  Heart as HeartIcon,
  Suitcase as SuitcaseIcon,
  Home as HomeIcon,
  Calendar as CalendarIcon,
  MusicNote as MusicNoteIcon,
  Globe as GlobeIcon,
  MediaImage as MediaImageIcon,
  Bookmark as BookmarkIcon,
  Palette as PaletteIcon,
  Position as PositionIcon,
  Drag as DragIcon,
  Settings as SettingsIcon,
  SunLight as SunLightIcon,
  HalfMoon as HalfMoonIcon,
  SidebarCollapse as SidebarCollapseIcon,
  SidebarExpand as SidebarExpandIcon,
} from "iconoir-react";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "ref"> & {
  size?: number;
};

// Keep sizing and accessibility consistent for decorative interface icons.
function icon(Component: typeof ArrowLeftIcon) {
  return function Icon({ size = 18, ...props }: IconProps) {
    return (
      <Component
        width={size}
        height={size}
        strokeWidth={1.5}
        aria-hidden="true"
        focusable="false"
        {...props}
      />
    );
  };
}
export type IconComponent = ReturnType<typeof icon>;

export const ChatBubble = icon(ChatBubbleIcon);
export const SendDiagonal = icon(SendDiagonalIcon);
export const Sparks = icon(SparksIcon);
export const ArrowLeft = icon(ArrowLeftIcon);
export const Check = icon(CheckIcon);
export const Copy = icon(CopyIcon);
export const WarningCircle = icon(WarningCircleIcon);
export const Download = icon(DownloadIcon);
export const Upload = icon(UploadIcon);
export const HardDrive = icon(HardDriveIcon);
export const Laptop = icon(LaptopIcon);
export const OpenNewWindow = icon(OpenNewWindowIcon);
export const CloudCheck = icon(CloudCheckIcon);
export function MoreHoriz({ size = 18, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <circle cx="5.5" cy="12" r="1.65" />
      <circle cx="12" cy="12" r="1.65" />
      <circle cx="18.5" cy="12" r="1.65" />
    </svg>
  );
}
export const Refresh = icon(RefreshIcon);
export const Plus = icon(PlusIcon);
export const Search = icon(SearchIcon);
export const Star = icon(StarIcon);
export const Trash = icon(TrashIcon);
export const Xmark = icon(XmarkIcon);
export const NavArrowDown = icon(NavArrowDownIcon);
export const NavArrowRight = icon(NavArrowRightIcon);
export const Page = icon(PageIcon);
export const Folder = icon(FolderIcon);
export const FolderPlus = icon(FolderPlusIcon);
export const EditPencil = icon(EditPencilIcon);
export const StatsUpSquare = icon(StatsUpSquareIcon);
export const Table2Columns = icon(Table2ColumnsIcon);
export const Bold = icon(BoldIcon);
export const Italic = icon(ItalicIcon);
export const Underline = icon(UnderlineIcon);
export const Strikethrough = icon(StrikethroughIcon);
export const Link = icon(LinkIcon);
export const ColorPicker = icon(ColorPickerIcon);
export const TextSize = icon(TextSizeIcon);
export const List = icon(ListIcon);
export const NumberedListLeft = icon(NumberedListLeftIcon);
export const TaskList = icon(TaskListIcon);
export const Quote = icon(QuoteIcon);
export const Code = icon(CodeIcon);
export const Undo = icon(UndoIcon);
export const Redo = icon(RedoIcon);
export const Book = icon(BookIcon);
export const LightBulb = icon(LightBulbIcon);
export const Heart = icon(HeartIcon);
export const Suitcase = icon(SuitcaseIcon);
export const Home = icon(HomeIcon);
export const Calendar = icon(CalendarIcon);
export const MusicNote = icon(MusicNoteIcon);
export const Globe = icon(GlobeIcon);
export const MediaImage = icon(MediaImageIcon);
export const Bookmark = icon(BookmarkIcon);
export const Palette = icon(PaletteIcon);
export const Position = icon(PositionIcon);
export const Drag = icon(DragIcon);
export const Settings = icon(SettingsIcon);
export const SunLight = icon(SunLightIcon);
export const HalfMoon = icon(HalfMoonIcon);
export const SidebarCollapse = icon(SidebarCollapseIcon);
export const SidebarExpand = icon(SidebarExpandIcon);
