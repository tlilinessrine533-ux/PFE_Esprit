package com.esprit.academicplatform.validation;

import com.esprit.academicplatform.common.enums.ValidationLevel;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ValidationHistoryRepository extends JpaRepository<ValidationHistory, Long> {

    List<ValidationHistory> findByActivityIdOrderByDecidedAtAsc(Long activityId);

    boolean existsByActivityIdAndValidationLevel(Long activityId, ValidationLevel validationLevel);
}
