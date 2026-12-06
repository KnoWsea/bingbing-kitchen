import React from 'react';

export type KitchenPetVariant = 'duo' | 'gaogao' | 'jiuyue' | 'celebrate' | 'loaf' | 'stretch';

interface PetMascotProps {
  variant?: KitchenPetVariant;
  className?: string;
  alt?: string;
}

const PET_META: Record<KitchenPetVariant, { src: string; defaultAlt: string }> = {
  duo: {
    src: './pets/kitchen-duo.webp',
    defaultAlt: '搞搞大厨与九月试吃官',
  },
  gaogao: {
    src: './pets/kitchen-gaogao.webp',
    defaultAlt: '搞搞小厨师',
  },
  jiuyue: {
    src: './pets/kitchen-jiuyue.webp',
    defaultAlt: '九月试吃官大爷坐',
  },
  celebrate: {
    src: './pets/celebrate-duo.webp',
    defaultAlt: '搞搞和九月开心欢呼',
  },
  loaf: {
    src: './pets/jiuyue-loaf.webp',
    defaultAlt: '九月揣手猫面包',
  },
  stretch: {
    src: './pets/jiuyue-stretch.webp',
    defaultAlt: '九月伸大懒腰',
  },
};

export const PetMascot: React.FC<PetMascotProps> = ({
  variant = 'duo',
  className = 'h-16 w-auto',
  alt,
}) => {
  const meta = PET_META[variant];
  return (
    <img
      src={meta.src}
      alt={alt ?? meta.defaultAlt}
      draggable={false}
      className={`select-none object-contain drop-shadow-[0_3px_6px_rgba(61,38,28,0.12)] ${className}`}
    />
  );
};
