package in.yograj.learnspringboot.railway_booking.service;

import in.yograj.learnspringboot.railway_booking.dto.UserRequestDTO;
import in.yograj.learnspringboot.railway_booking.dto.UserResponseDTO;
import in.yograj.learnspringboot.railway_booking.entity.User;
import in.yograj.learnspringboot.railway_booking.exception.DuplicateUserException;
import in.yograj.learnspringboot.railway_booking.exception.ResourceNotFoundException;
import in.yograj.learnspringboot.railway_booking.repository.UserRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class UserServiceImpl implements UserService {

    public static final String UNIFORM_DUPLICATE_MESSAGE =
            "Registration could not be completed with the provided details";

    // UserServiceImpl user profile se judi validation aur password handling manage karta hai.
    // Yahan direct password raw storage nahi hoti; BCrypt encoding ke baad save hoti hai.

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public UserServiceImpl(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public UserResponseDTO registerUser(UserRequestDTO dto) {
        if (dto == null) {
            throw new IllegalArgumentException("User request payload is required");
        }

        String username = dto.username() == null ? "" : dto.username().trim();
        String email = dto.email() == null ? "" : dto.email().trim();

        boolean usernameTaken = userRepository.existsByUsername(username);
        boolean emailTaken = userRepository.existsByEmail(email);
        if (usernameTaken || emailTaken) {
            // Equalize CPU work with BCrypt hashing before returning uniform 409 conflict
            String timingInput = (dto.password() != null && !dto.password().isBlank())
                    ? dto.password()
                    : "railora-dummy-timing-equalizer";
            passwordEncoder.encode(timingInput);
            throw new DuplicateUserException(UNIFORM_DUPLICATE_MESSAGE);
        }

        User user = new User();
        user.setUsername(username);
        user.setFullName(dto.fullName().trim());
        user.setEmail(email);
        user.setPhoneNumber(dto.phoneNumber());
        user.setPassword(passwordEncoder.encode(dto.password()));
        user.setStatus("ACTIVE");
        user.setRole("ROLE_USER");

        User saved = userRepository.save(user);

        return mapToResponse(saved);
    }

    @Override
    public List<UserResponseDTO> getAllUsers() {
        return userRepository.findAll()
                .stream()
                .map(this::mapToResponse)
                .toList();
    }

    @Override
    public UserResponseDTO getUserById(Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with id: " + id));

        return mapToResponse(user);
    }

    @Override
    public UserResponseDTO getUserByUsername(String username) {
        User user = userRepository.findByUsername(username)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with username: " + username));

        return mapToResponse(user);
    }

    @Override
    public void deleteUser(Long id) {
        userRepository.deleteById(id);
    }

    private UserResponseDTO mapToResponse(User user) {
        return new UserResponseDTO(
                user.getUserId(),
                user.getUsername(),
                user.getFullName(),
                user.getEmail(),
                user.getPhoneNumber(),
                user.getStatus(),
                user.getCreatedAt()
        );
    }
}
